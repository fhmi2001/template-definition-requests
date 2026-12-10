"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { requireAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import type { ActionState } from "@/lib/action-state";
import { uuidSchema } from "@/lib/validation";
import { IMPORT_MAX_VARIABLES, IMPORT_PLEDGE_MAX_BYTES, MAX_REQUEST_FILE_BYTES, type RowInput, type RowResult } from "@/lib/request-import";
import { RequestFileError, readRequestsFile } from "@/server/request-import/read";
import { aiBlocking, loadContext, runRowAi, validateRows } from "@/server/request-import/validate";
import { applyImportStep, importIsExpired } from "@/server/request-import/apply";
import type { ApplyProgress, CheckProgress } from "@/actions/request-imports";

/**
 * رفع الطلبات من الإدارة نيابةً عن العميل (إكسل أو إدخال يدوي).
 * يمرّ بنفس مسار رفع العميل تماماً: نفس الشروط، نفس الفحص، نفس المعاينة، ثم التقديم.
 * الفرق الوحيد: المشرف يختار العميل ويكتب بريد الإشعارات، وكل عملية تُسجَّل في سجل التدقيق.
 */
const BASE = "/admin/upload";
const AI_CHUNK = 4;

const headSchema = z.object({
  clientId: z.uuid(),
  notifyEmail: z.email().max(254).transform((v) => v.trim().toLowerCase()),
});

type Head = { client: { id: string; name: string }; notifyEmail: string; sendEmail: boolean; locale: string; userId: string | null };

/** رأس الرفع المشترك بين الإكسل واليدوي: العميل، بريد الإشعارات (إلزامي)، هل يُرسل الإشعار، ولغة رسائل العميل. */
async function readHead(formData: FormData): Promise<Head | { error: "au.err.client" | "au.err.email" }> {
  const parsed = headSchema.safeParse({ clientId: formData.get("clientId"), notifyEmail: String(formData.get("notifyEmail") ?? "").trim() });
  if (!parsed.success) return { error: parsed.error.issues[0]?.path[0] === "clientId" ? "au.err.client" : "au.err.email" };
  const client = await db.client.findFirst({ where: { id: parsed.data.clientId, isActive: true }, select: { id: true, name: true } });
  if (!client) return { error: "au.err.client" };
  const raw = String(formData.get("locale") ?? "");
  // إن كان البريد لمستخدم مسجل عند هذا العميل يُربط الطلب به، وإلا يبقى الطلب للعميل دون مستخدم
  const user = await db.user.findFirst({ where: { clientId: client.id, email: parsed.data.notifyEmail }, select: { id: true } });
  return {
    client,
    notifyEmail: parsed.data.notifyEmail,
    sendEmail: formData.get("sendEmail") === "on",
    locale: isLocale(raw) ? raw : DEFAULT_LOCALE,
    userId: user?.id ?? null,
  };
}

async function createImport(adminId: string, head: Head, fileName: string, sha: string, inputs: RowInput[], source: "excel" | "manual") {
  const rows: RowResult[] = inputs.map((input) => ({ input, verdict: "pending", notes: [] }));
  const imp = await db.requestImport.create({
    data: {
      clientId: head.client.id,
      userId: head.userId,
      adminId,
      notifyEmail: head.notifyEmail,
      sendEmail: head.sendEmail,
      locale: head.locale,
      fileName,
      fileSha256: sha,
      rows: rows as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  await audit({
    adminId,
    action: "request_upload.create",
    entityType: "request_import",
    entityId: imp.id,
    metadata: { source, clientId: head.client.id, notifyEmail: head.notifyEmail, sendEmail: head.sendEmail, rows: inputs.length },
  });
  return imp.id;
}

/** رفع ملف الإكسل نيابةً عن العميل. لا يُقدَّم شيء قبل التأكيد في صفحة المعاينة. */
export async function adminUploadRequestsFileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const head = await readHead(formData);
  if ("error" in head) return { error: t(head.error) };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: t("upload.chooseFile") };
  if (!/\.xlsx$/i.test(file.name)) return { error: t("upload.xlsxOnly") };
  if (file.size > MAX_REQUEST_FILE_BYTES) return { error: t("upload.tooBig", { mb: 2 }) };
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) return { error: t("upload.notExcel") };
  let inputs: RowInput[];
  try {
    inputs = await readRequestsFile(buffer);
  } catch (e) {
    if (e instanceof RequestFileError) return { error: t(e.key, e.params) };
    console.error("[admin-upload] تعذّرت قراءة الملف", e);
    return { error: t("upload.unreadable") };
  }
  const id = await createImport(admin.id, head, file.name.replace(/[\\/]/g, "_").slice(0, 255), createHash("sha256").update(buffer).digest("hex"), inputs, "excel");
  redirect(`${BASE}/${id}`);
}

/** الإدخال اليدوي لطلب واحد: يُبنى منه صف واحد بنفس أعمدة ملف الإكسل، ثم يمرّ بنفس الفحص والمعاينة. */
export async function adminManualRequestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const head = await readHead(formData);
  if ("error" in head) return { error: t(head.error) };
  const text = (k: string, max: number) => String(formData.get(k) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
  const input: RowInput = {
    row: 1,
    senderName: text("senderName", 40),
    senderType: text("senderType", 40),
    awarenessClientName: text("awarenessClientName", 255),
    templateName: text("templateName", 300),
    templateDescription: text("templateDescription", 2000),
    message: text("message", 4000),
    vars: Array.from({ length: IMPORT_MAX_VARIABLES }, (_, i) => ({
      name: text(`var${i + 1}Name`, 100),
      type: text(`var${i + 1}Type`, 30),
      length: text(`var${i + 1}Length`, 10),
    })),
  };
  if (!input.senderName || !input.message) return { error: t("au.err.manualRequired") };
  const sha = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const id = await createImport(admin.id, head, t("au.manualFileName"), sha, [input], "manual");
  redirect(`${BASE}/${id}`);
}

type Preview = { id: string; createdAt: Date; client: { id: string; name: string } };

/** دفعة من الإدارة ما زالت في المعاينة. أي مشرف يستطيع متابعتها. */
async function adminPreview(importId: string): Promise<Preview | null> {
  const id = uuidSchema.safeParse(importId);
  if (!id.success) return null;
  const imp = await db.requestImport.findFirst({
    where: { id: id.data, adminId: { not: null }, status: "PREVIEW" },
    select: { id: true, createdAt: true, client: { select: { id: true, name: true } } },
  });
  return imp && !importIsExpired(imp.createdAt) ? imp : null;
}

export async function adminUploadPledgeAction(importId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const { t } = await getT();
  const imp = await adminPreview(importId);
  if (!imp) return { error: t("ri.err.notPreview") };
  const file = formData.get("pledge");
  if (!(file instanceof File) || file.size === 0) return { error: t("req.err.pledgeChoose") };
  if (file.size > IMPORT_PLEDGE_MAX_BYTES) return { error: t("req.err.pledgeSize") };
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length < 5 || buf.subarray(0, 5).toString("latin1") !== "%PDF-") return { error: t("req.err.pledgeType") };
  const base = file.name.replace(/[\\/\r\n"]/g, "_").replace(/\.[^.]*$/, "").slice(0, 200) || "pledge";
  await db.requestImport.update({
    where: { id: imp.id },
    data: { pledgeName: `${base}.pdf`, pledgeSha256: createHash("sha256").update(buf).digest("hex"), pledgeData: new Uint8Array(buf) },
  });
  revalidatePath(`${BASE}/${imp.id}`);
  return { ok: true, message: t("req.ok.pledgeUploaded") };
}

export async function adminSaveAwarenessNamesAction(importId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const { t } = await getT();
  const imp = await adminPreview(importId);
  if (!imp) return { error: t("ri.err.notPreview") };
  const full = await db.requestImport.findUnique({ where: { id: imp.id }, select: { rows: true } });
  const stored = (full?.rows ?? []) as unknown as RowResult[];
  const changed = new Set<number>();
  const inputs = stored.map((r) => {
    if (r.verdict !== "needsName") return r.input;
    const v = String(formData.get(`name_${r.input.row}`) ?? "").trim();
    if (!v) return r.input;
    changed.add(r.input.row);
    return { ...r.input, awarenessClientName: v };
  });
  if (changed.size === 0) return { error: t("ri.err.nameEmpty") };
  const fresh = await validateRows(await loadContext(imp.client), inputs);
  const rows = stored.map((r, i) => (changed.has(r.input.row) ? fresh[i] : r));
  await db.requestImport.update({ where: { id: imp.id }, data: { rows: rows as unknown as Prisma.InputJsonValue } });
  revalidatePath(`${BASE}/${imp.id}`);
  return { ok: true, message: t("ri.nameSaved") };
}

/** خطوة فحص واحدة: نفس خطوات فحص رفع العميل (الشروط والتكرار، ثم الذكاء الاصطناعي على دفعات). */
export async function adminCheckImportStepAction(importId: string): Promise<CheckProgress> {
  await requireAdmin();
  const { t } = await getT();
  const imp = await adminPreview(importId);
  if (!imp) return { ok: false, error: t("ri.err.notPreview") };
  const full = await db.requestImport.findUnique({ where: { id: imp.id }, select: { rows: true } });
  let rows = (full?.rows ?? []) as unknown as RowResult[];
  const ctx = await loadContext(imp.client);
  const save = (r: RowResult[]) => db.requestImport.update({ where: { id: imp.id }, data: { rows: r as unknown as Prisma.InputJsonValue } });

  if (rows.some((r) => r.verdict === "pending")) {
    rows = await validateRows(ctx, rows.map((r) => r.input));
    await save(rows);
    const waiting = rows.some((r) => r.aiPending);
    return { ok: true, phase: waiting ? "ai" : "done", done: rows.filter((r) => !r.aiPending).length, total: rows.length };
  }
  const pending = rows.filter((r) => r.aiPending);
  if (pending.length === 0) return { ok: true, phase: "done", done: rows.length, total: rows.length };
  const blocking = await aiBlocking();
  const checked = await Promise.all(pending.slice(0, AI_CHUNK).map((r) => runRowAi(ctx, r, blocking).catch(() => ({ ...r, aiPending: false }))));
  const byRow = new Map(checked.map((r) => [r.input.row, r]));
  rows = rows.map((r) => byRow.get(r.input.row) ?? r);
  await save(rows);
  const left = rows.filter((r) => r.aiPending).length;
  return { ok: true, phase: left ? "ai" : "done", done: rows.length - left, total: rows.length };
}

/** خطوة تقديم واحدة (حتى 10 قوالب). الطلبات تُسجَّل «مستلمة» باسم العميل، والمشرف يُحفظ داخلياً فقط. */
export async function adminApplyImportStepAction(importId: string): Promise<ApplyProgress> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const id = uuidSchema.safeParse(importId);
  if (!id.success) return { ok: false, error: t("v.invalidIdDot") };
  const imp = await db.requestImport.findFirst({
    where: { id: id.data, adminId: { not: null } },
    select: { userId: true, notifyEmail: true, sendEmail: true, locale: true, client: { select: { id: true, name: true } } },
  });
  if (!imp) return { ok: false, error: t("ri.err.notPreview") };
  const r = await applyImportStep(
    id.data,
    {
      userId: imp.userId,
      client: imp.client,
      locale: imp.locale && isLocale(imp.locale) ? imp.locale : DEFAULT_LOCALE,
      adminId: admin.id,
      notifyEmail: imp.notifyEmail,
      sendSummary: imp.sendEmail,
    },
    t.x,
  );
  if (!r.ok) return { ok: false, error: t(r.error) };
  if (r.items.some((i) => i.status === "created")) {
    await audit({
      adminId: admin.id,
      action: "request_upload.apply",
      entityType: "request_import",
      entityId: id.data,
      metadata: { clientId: imp.client.id, created: r.items.filter((i) => i.status === "created").map((i) => i.reference) },
    });
  }
  if (r.finished) {
    revalidatePath(`${BASE}/${id.data}`);
    revalidatePath("/admin/requests");
  }
  return r;
}

export async function adminCancelRequestImportAction(importId: string): Promise<void> {
  const { admin } = await requireAdmin();
  const imp = await adminPreview(importId);
  const started = imp ? ((await db.requestImport.findUnique({ where: { id: imp.id }, select: { result: true } }))?.result as unknown[] | null)?.length : 0;
  if (imp && !started) {
    await db.requestImport.update({ where: { id: imp.id }, data: { status: "CANCELLED", pledgeData: null, finishedAt: new Date() } });
    await audit({ adminId: admin.id, action: "request_upload.cancel", entityType: "request_import", entityId: imp.id });
  }
  redirect(BASE);
}
