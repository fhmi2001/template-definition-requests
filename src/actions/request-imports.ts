"use server";

import { runLogged } from "@/server/app-log";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import type { ActionState } from "@/lib/action-state";
import { uuidSchema } from "@/lib/validation";
import { IMPORT_PLEDGE_MAX_BYTES, MAX_REQUEST_FILE_BYTES, type AppliedItem, type RowResult } from "@/lib/request-import";
import { RequestFileError, readRequestsFile } from "@/server/request-import/read";
import { aiBlocking, loadContext, runRowAi, validateRows } from "@/server/request-import/validate";
import { applyImportStep, importIsExpired } from "@/server/request-import/apply";

const BASE = "/requests/import";

/** رفع الملف: يُقرأ ويُفحص كل صف بنفس شروط المنصة، ثم تُعرض المعاينة. لا يُقدَّم شيء قبل التأكيد. */
async function uploadRequestsFileActionImpl(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { userId, client, behalf } = await requireUser();
  const { t } = await getT();
  // وضع النيابة: رفع الإكسل من قسم «رفع طلبات» في لوحة الإدارة
  if (behalf) return { error: t("au.err.behalfExcel") };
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
      userId,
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
  const imp = await db.requestImport.findFirst({ where: { id: id.data, clientId, adminId: null, status: "PREVIEW" }, select: { id: true, createdAt: true } });
  return imp && !importIsExpired(imp.createdAt) ? imp : null;
}

/** خطاب التعهد الواحد للدفعة: شرط لقبول الصفوف التي تستخدم استثناءً. */
async function uploadImportPledgeActionImpl(importId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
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
async function saveAwarenessNamesActionImpl(importId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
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
async function checkImportStepActionImpl(importId: string): Promise<CheckProgress> {
  const { client } = await requireUser();
  const { t } = await getT();
  const imp = await ownPreview(importId, client.id);
  if (!imp) return { ok: false, error: t("ri.err.notPreview") };
  const full = await db.requestImport.findUnique({ where: { id: imp.id }, select: { rows: true } });
  let rows = (full?.rows ?? []) as unknown as RowResult[];
  const ctx = await loadContext(client);
  const save = (r: RowResult[]) => db.requestImport.update({ where: { id: imp.id }, data: { rows: r as unknown as Prisma.InputJsonValue } });

  if (rows.some((r) => r.verdict === "pending")) {
    // المرحلة الأولى: الشروط وعدم التكرار. ثم يبدأ الفحص الإضافي مباشرة لكل ما اجتازها
    rows = await validateRows(ctx, rows.map((r) => r.input));
    await save(rows);
    const waiting = rows.some((r) => r.aiPending);
    return { ok: true, phase: waiting ? "ai" : "done", done: rows.filter((r) => !r.aiPending).length, total: rows.length };
  }
  const pending = rows.filter((r) => r.aiPending);
  if (pending.length === 0) return { ok: true, phase: "done", done: rows.length, total: rows.length };
  const blocking = await aiBlocking();
  // نتيجة كل رسالة تُحفظ ببصمتها (انظر runAiCheck) فلا تُفحص الرسالة نفسها مرة ثانية
  const checked = await Promise.all(pending.slice(0, AI_CHUNK).map((r) => runRowAi(ctx, r, blocking).catch(() => ({ ...r, aiPending: false }))));
  const byRow = new Map(checked.map((r) => [r.input.row, r]));
  rows = rows.map((r) => byRow.get(r.input.row) ?? r);
  await save(rows);
  const left = rows.filter((r) => r.aiPending).length;
  return { ok: true, phase: left ? "ai" : "done", done: rows.length - left, total: rows.length };
}

export type ApplyProgress = { ok: true; done: number; total: number; finished: boolean; items: AppliedItem[] } | { ok: false; error: string };

/**
 * خطوة تقديم واحدة (حتى 10 قوالب) تستدعيها نافذة التقدم بالتتابع. آمنة للإعادة: لا يتكرر قالب سُجّل.
 */
async function applyImportStepActionImpl(importId: string): Promise<ApplyProgress> {
  const { userId, client, behalf } = await requireUser();
  const { t, locale } = await getT();
  if (behalf) return { ok: false, error: t("au.err.behalfExcel") };
  const id = uuidSchema.safeParse(importId);
  if (!id.success) return { ok: false, error: t("v.invalidIdDot") };
  const r = await applyImportStep(id.data, { userId, client: { id: client.id, name: client.name }, locale }, t.x);
  if (!r.ok) return { ok: false, error: t(r.error) };
  if (r.finished) {
    revalidatePath(`${BASE}/${id.data}`);
    revalidatePath("/requests");
  }
  return r;
}

async function cancelRequestImportActionImpl(importId: string): Promise<void> {
  const { client } = await requireUser();
  const imp = await ownPreview(importId, client.id);
  // بعد أن يبدأ التسجيل لا يُلغى (سُجّل بعض القوالب فعلاً)
  const started = imp ? ((await db.requestImport.findUnique({ where: { id: imp.id }, select: { result: true } }))?.result as unknown[] | null)?.length : 0;
  if (imp && !started) await db.requestImport.update({ where: { id: imp.id }, data: { status: "CANCELLED", pledgeData: null, finishedAt: new Date() } });
  redirect(BASE);
}

// ── سجل التشغيل: كل إجراء يُنفَّذ عبر runLogged فيُسجَّل ما حدث (نجاح، رفض، تحويل، خطأ) دون تغيير سلوكه ──
export async function uploadRequestsFileAction(...args: Parameters<typeof uploadRequestsFileActionImpl>): Promise<Awaited<ReturnType<typeof uploadRequestsFileActionImpl>>> {
  return runLogged("import.uploadRequestsFile", args, () => uploadRequestsFileActionImpl(...args));
}
export async function uploadImportPledgeAction(...args: Parameters<typeof uploadImportPledgeActionImpl>): Promise<Awaited<ReturnType<typeof uploadImportPledgeActionImpl>>> {
  return runLogged("import.uploadImportPledge", args, () => uploadImportPledgeActionImpl(...args));
}
export async function saveAwarenessNamesAction(...args: Parameters<typeof saveAwarenessNamesActionImpl>): Promise<Awaited<ReturnType<typeof saveAwarenessNamesActionImpl>>> {
  return runLogged("import.saveAwarenessNames", args, () => saveAwarenessNamesActionImpl(...args));
}
export async function checkImportStepAction(...args: Parameters<typeof checkImportStepActionImpl>): Promise<Awaited<ReturnType<typeof checkImportStepActionImpl>>> {
  return runLogged("import.checkImportStep", args, () => checkImportStepActionImpl(...args), { quiet: true });
}
export async function applyImportStepAction(...args: Parameters<typeof applyImportStepActionImpl>): Promise<Awaited<ReturnType<typeof applyImportStepActionImpl>>> {
  return runLogged("import.applyImportStep", args, () => applyImportStepActionImpl(...args));
}
export async function cancelRequestImportAction(...args: Parameters<typeof cancelRequestImportActionImpl>): Promise<Awaited<ReturnType<typeof cancelRequestImportActionImpl>>> {
  return runLogged("import.cancelRequestImport", args, () => cancelRequestImportActionImpl(...args));
}
