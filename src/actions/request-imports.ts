"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import type { ActionState } from "@/lib/action-state";
import { uuidSchema } from "@/lib/validation";
import { IMPORT_PLEDGE_MAX_BYTES, MAX_REQUEST_FILE_BYTES, type RowResult } from "@/lib/request-import";
import { RequestFileError, readRequestsFile } from "@/server/request-import/read";
import { aiBlocking, loadContext, runRowAi, validateRows } from "@/server/request-import/validate";
import { applyRequestImport, importIsExpired } from "@/server/request-import/apply";

const BASE = "/requests/import";

/** رفع الملف: يُقرأ ويُفحص كل صف بنفس شروط المنصة، ثم تُعرض المعاينة. لا يُقدَّم شيء قبل التأكيد. */
export async function uploadRequestsFileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, client } = await requireUser();
  const { t } = await getT();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: t("upload.chooseFile") };
  if (!/\.xlsx$/i.test(file.name)) return { error: t("upload.xlsxOnly") };
  if (file.size > MAX_REQUEST_FILE_BYTES) return { error: t("upload.tooBig", { mb: 2 }) };
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) return { error: t("upload.notExcel") };

  let inputs;
  try {
    inputs = await readRequestsFile(buffer);
  } catch (e) {
    if (e instanceof RequestFileError) return { error: t(e.key, e.params) };
    console.error("[request-import] تعذّرت قراءة الملف", e);
    return { error: t("upload.unreadable") };
  }

  // الرفع أولاً: الصفوف تُحفظ «قيد الفحص»، ثم تتولى صفحة المعاينة الفحص بشريط تقدم
  const rows: RowResult[] = inputs.map((input) => ({ input, verdict: "pending", notes: [] }));
  const imp = await db.requestImport.create({
    data: {
      clientId: client.id,
      userId: user.id,
      fileName: file.name.replace(/[\\/]/g, "_").slice(0, 255),
      fileSha256: createHash("sha256").update(buffer).digest("hex"),
      rows: rows as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  redirect(`${BASE}/${imp.id}`);
}

async function ownPreview(importId: string, clientId: string) {
  const id = uuidSchema.safeParse(importId);
  if (!id.success) return null;
  const imp = await db.requestImport.findFirst({ where: { id: id.data, clientId, status: "PREVIEW" }, select: { id: true, createdAt: true } });
  return imp && !importIsExpired(imp.createdAt) ? imp : null;
}

/** خطاب التعهد الواحد للدفعة: شرط لقبول الصفوف التي تستخدم استثناءً. */
export async function uploadImportPledgeAction(importId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { client } = await requireUser();
  const { t } = await getT();
  const imp = await ownPreview(importId, client.id);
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

/** أسماء الجهات (Client Name) لقوالب Awareness: شرط لقبولها. تُعاد فحوص الصفوف التي أُضيف لها الاسم. */
export async function saveAwarenessNamesAction(importId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { client } = await requireUser();
  const { t } = await getT();
  const imp = await ownPreview(importId, client.id);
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
  // الصفوف التي أُضيف لها الاسم فقط تُعاد فحوصها (والذكاء الاصطناعي لها يجري بعدها بشريط التقدم)
  const fresh = await validateRows(await loadContext(client), inputs);
  const rows = stored.map((r, i) => (changed.has(r.input.row) ? fresh[i] : r));
  await db.requestImport.update({ where: { id: imp.id }, data: { rows: rows as unknown as Prisma.InputJsonValue } });
  revalidatePath(`${BASE}/${imp.id}`);
  return { ok: true, message: t("ri.nameSaved") };
}

export type CheckProgress = { ok: true; phase: "rules" | "ai" | "done"; done: number; total: number } | { ok: false; error: string };
const AI_CHUNK = 4;

/**
 * خطوة فحص واحدة تستدعيها صفحة المعاينة بالتتابع: الأولى تفحص الشروط والتكرار لكل الصفوف،
 * ثم كل خطوة تالية تفحص دفعة صغيرة بالذكاء الاصطناعي. التقدم محفوظ في الصفوف نفسها.
 */
export async function checkImportStepAction(importId: string): Promise<CheckProgress> {
  const { client } = await requireUser();
  const { t } = await getT();
  const imp = await ownPreview(importId, client.id);
  if (!imp) return { ok: false, error: t("ri.err.notPreview") };
  const full = await db.requestImport.findUnique({ where: { id: imp.id }, select: { rows: true } });
  let rows = (full?.rows ?? []) as unknown as RowResult[];
  if (rows.some((r) => r.verdict === "pending")) {
    // فحص كل الشروط (دون ذكاء اصطناعي). الفحص الذكي يتأخر إلى لحظة تقديم القوالب المجتازة
    const ctx = await loadContext(client);
    rows = await validateRows(ctx, rows.map((r) => r.input));
    await db.requestImport.update({ where: { id: imp.id }, data: { rows: rows as unknown as Prisma.InputJsonValue } });
  }
  return { ok: true, phase: "done", done: rows.length, total: rows.length };
}

/** عند تقديم المجتازة: بدء صفحة إعادة التحقق إن بقي فحص ذكي معلّق، وإلا يُقدَّم مباشرة. */
export async function beginVerifyAction(importId: string): Promise<void> {
  const { client } = await requireUser();
  const imp = await ownPreview(importId, client.id);
  if (!imp) redirect(BASE);
  redirect(`${BASE}/${imp.id}/verify`);
}

export type VerifyProgress =
  | { ok: false; error: string }
  | { ok: true; phase: "verify"; done: number; total: number }
  | { ok: true; phase: "errors" | "ready" };

/** خطوة من «إعادة التحقق»: تفحص دفعة صغيرة؛ عند انتهائها إما أخطاء جديدة (العودة للنتائج) أو جاهز للتقديم. */
export async function verifyStepAction(importId: string): Promise<VerifyProgress> {
  const { client } = await requireUser();
  const { t } = await getT();
  const imp = await ownPreview(importId, client.id);
  if (!imp) return { ok: false, error: t("ri.err.notPreview") };
  const full = await db.requestImport.findUnique({ where: { id: imp.id }, select: { rows: true } });
  let rows = (full?.rows ?? []) as unknown as RowResult[];
  const save = (r: RowResult[]) => db.requestImport.update({ where: { id: imp.id }, data: { rows: r as unknown as Prisma.InputJsonValue } });
  if (rows.some((r) => r.verdict === "pending")) return { ok: false, error: t("ri.err.notChecked") };

  // أول خطوة: نعلّم الصفوف المطلوب فحصها لحساب التقدم
  if (!rows.some((r) => r.aiQueued) && rows.some((r) => r.aiPending)) {
    rows = rows.map((r) => (r.aiPending ? { ...r, aiQueued: true } : r));
    await save(rows);
  }
  const pending = rows.filter((r) => r.aiPending && r.aiQueued);
  if (pending.length > 0) {
    const ctx = await loadContext(client);
    const blocking = await aiBlocking();
    const checked = await Promise.all(pending.slice(0, AI_CHUNK).map((r) => runRowAi(ctx, r, blocking).catch(() => ({ ...r, aiPending: false }))));
    const byRow = new Map(checked.map((r) => [r.input.row, r]));
    rows = rows.map((r) => byRow.get(r.input.row) ?? r);
    await save(rows);
    const queued = rows.filter((r) => r.aiQueued).length;
    const left = rows.filter((r) => r.aiPending && r.aiQueued).length;
    if (left > 0) return { ok: true, phase: "verify", done: queued - left, total: queued };
  }
  // اكتمل: أخطاء جديدة؟ (صف كان مجتازاً وسقط الآن) ثم تصفير العلامة
  const newErrors = rows.some((r) => r.aiQueued && r.verdict === "fail");
  await save(rows.map((r) => (r.aiQueued ? { ...r, aiQueued: false } : r)));
  return { ok: true, phase: newErrors ? "errors" : "ready" };
}

export async function applyRequestImportAction(importId: string, _prev: ActionState): Promise<ActionState> {
  const { user, client } = await requireUser();
  const { t, locale } = await getT();
  const id = uuidSchema.safeParse(importId);
  if (!id.success) return { error: t("v.invalidIdDot") };
  const outcome = await applyRequestImport(id.data, { userId: user.id, client: { id: client.id, name: client.name }, locale });
  if (!outcome.ok) return { error: t(outcome.error) };
  revalidatePath(`${BASE}/${id.data}`);
  revalidatePath("/requests");
  redirect(`${BASE}/${id.data}`);
}

export async function cancelRequestImportAction(importId: string): Promise<void> {
  const { client } = await requireUser();
  const imp = await ownPreview(importId, client.id);
  if (imp) await db.requestImport.update({ where: { id: imp.id }, data: { status: "CANCELLED", pledgeData: null, finishedAt: new Date() } });
  redirect(BASE);
}
