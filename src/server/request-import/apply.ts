import "server-only";
import { after } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { IMPORT_TTL_HOURS, type AppliedItem, type ApplyOutcome, type Note, type RowResult } from "@/lib/request-import";
import { sendImportSummary } from "@/server/email/import-summary";
import type { MessageKey, TX } from "@/i18n/translate";
import { referenceText } from "@/server/requests";
import { loadContext, validateRows } from "./validate";

export const importIsExpired = (createdAt: Date) => Date.now() - createdAt.getTime() > IMPORT_TTL_HOURS * 3600_000;

/**
 * من يقدّم الدفعة. عند الرفع من الإدارة نيابةً عن العميل: userId قد يكون null (البريد غير مسجل)،
 * و adminId المشرف، و notifyEmail بريد الإشعارات، و sendSummary هل يُرسل بريد الاستلام.
 */
export type Actor = {
  userId: string | null;
  client: { id: string; name: string };
  locale: string;
  adminId?: string | null;
  notifyEmail?: string | null;
  sendSummary?: boolean;
};

/** عدد القوالب التي تُسجَّل في الخطوة الواحدة (تبقى كل خطوة ضمن مهلة الخادم). */
export const APPLY_BATCH = 10;

export type ApplyStep = { ok: true; done: number; total: number; finished: boolean; items: AppliedItem[] } | { ok: false; error: MessageKey };

const isCreatable = (r: RowResult) => r.verdict !== "fail" && r.verdict !== "needsName";

/**
 * خطوة تقديم واحدة: تسجّل حتى APPLY_BATCH قالباً من المجتازة كطلبات «مستلمة» بنفس مسار المنصة
 * (رقم المرجع، سجل الحالة، البريد). تستدعيها الصفحة بالتتابع مع شريط تقدم.
 * - التقدم محفوظ في result: كل قالب يُسجَّل وتُسجَّل نتيجته في معاملة واحدة، فلا يتكرر قالب
 *   مهما أُعيدت الخطوة أو تزامنت، وإن انقطع الاتصال يُكمل من حيث توقف.
 * - يُعاد فحص كل قالب عند تسجيله (مرسل، طلب مطابق جديد، مثلاً من ملف رُفع قبل قليل).
 * - لا تُعلَّم الدفعة «مقدَّمة» ويُرسل ملخص البريد إلا بعد آخر قالب.
 */
export async function applyImportStep(importId: string, actor: Actor, tx: TX): Promise<ApplyStep> {
  // دفعات الإدارة لا يقدّمها إلا مشرف، ودفعات العميل لا يقدّمها إلا العميل
  const imp = await db.requestImport.findFirst({ where: { id: importId, clientId: actor.client.id, adminId: actor.adminId ? { not: null } : null } });
  if (!imp) return { ok: false, error: "ri.err.notPreview" };
  const stored = imp.rows as unknown as RowResult[];
  const creatable = new Set(stored.filter(isCreatable).map((r) => r.input.row));
  const progress = (o: ApplyOutcome[]) => o.filter((x) => creatable.has(x.row)).length;

  if (imp.status === "APPLIED") {
    return { ok: true, done: creatable.size, total: creatable.size, finished: true, items: [] };
  }
  if (imp.status !== "PREVIEW") return { ok: false, error: "ri.err.notPreview" };
  const prior = (imp.result as unknown as ApplyOutcome[] | null) ?? [];
  if (prior.length === 0 && importIsExpired(imp.createdAt)) return { ok: false, error: "ri.err.expired" };
  if (stored.some((r) => r.verdict === "pending" || r.aiPending)) return { ok: false, error: "ri.err.notChecked" };
  const hasPledge = !!imp.pledgeData;
  if (!hasPledge && stored.some((r) => r.verdict === "needsPledge")) return { ok: false, error: "ri.err.pledgeRequired" };

  const doneRows = new Set(prior.map((o) => o.row));
  const items: AppliedItem[] = [];

  /** يسجّل نتيجة صف في result داخل معاملة (يعيد false إن سبقه إليها غيره). */
  const record = async (trx: Prisma.TransactionClient, outcome: ApplyOutcome): Promise<boolean> => {
    const cur = await trx.requestImport.findUnique({ where: { id: imp.id }, select: { status: true, result: true } });
    const list = (cur?.result as unknown as ApplyOutcome[] | null) ?? [];
    if (!cur || cur.status !== "PREVIEW" || list.some((o) => o.row === outcome.row)) return false;
    await trx.requestImport.update({ where: { id: imp.id }, data: { result: [...list, outcome] as unknown as Prisma.InputJsonValue } });
    return true;
  };
  const lockClient = (trx: Prisma.TransactionClient) => trx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.client.id}))`;

  // الصفوف التي لا تُقدَّم أصلاً (راسبة أو تنتظر اسم الجهة): تُسجَّل نتيجتها مرة واحدة
  for (const row of stored) {
    if (isCreatable(row) || doneRows.has(row.input.row)) continue;
    const reason: Note = row.verdict === "needsName" ? { level: "warning", k: "ri.note.needsName" } : { level: "error", k: "ri.res.failed" };
    await db.$transaction(async (trx) => {
      await lockClient(trx);
      await record(trx, { row: row.input.row, status: "skipped", reason });
    });
    doneRows.add(row.input.row);
  }

  const todo = stored.filter((r) => isCreatable(r) && !doneRows.has(r.input.row)).slice(0, APPLY_BATCH);
  const fresh = todo.length ? await validateRows(await loadContext(actor.client), todo.map((r) => r.input)) : [];
  const freshByRow = new Map(fresh.map((r) => [r.input.row, r]));

  for (const row of todo) {
    const now = freshByRow.get(row.input.row);
    const input = row.input;
    const base = {
      row: input.row,
      senderName: now?.senderName ?? row.senderName ?? input.senderName,
      senderType: now?.data?.senderType ?? input.senderType,
      customerType: now?.data?.customerType ?? null,
      awarenessClientName: now?.data?.awarenessClientName ?? (input.awarenessClientName || null),
      templateName: input.templateName,
      templateDescription: input.templateDescription,
      content: now?.data?.content ?? input.message,
      variables: (now?.data?.variables ?? []).map((v, k) => ({ name: now?.data?.varNames?.[k] ?? "", type: v.type, length: v.length })),
    };
    const skip = async (reason: Note) => {
      const ok = await db.$transaction(async (trx) => {
        await lockClient(trx);
        return record(trx, { row: input.row, status: "skipped", reason });
      });
      if (ok) items.push({ ...base, status: "skipped", reference: "—", reason: tx(reason.k, reason.p) });
    };
    if (!now || now.verdict === "fail" || !now.data) {
      await skip(now?.notes.find((n) => n.level === "error") ?? { level: "error", k: "ri.res.failed" });
      continue;
    }
    if (now.verdict === "needsPledge" && !hasPledge) {
      await skip({ level: "error", k: "ri.err.pledgeRequired" });
      continue;
    }
    const d = now.data;
    const exceptions = now.exceptions ?? [];
    const result = await db.$transaction(async (trx) => {
      await lockClient(trx);
      // سبقتني خطوة أخرى (إعادة محاولة أو تبويب ثانٍ): لا إنشاء ثانٍ
      const cur = await trx.requestImport.findUnique({ where: { id: imp.id }, select: { status: true, result: true } });
      const list = (cur?.result as unknown as ApplyOutcome[] | null) ?? [];
      if (!cur || cur.status !== "PREVIEW" || list.some((o) => o.row === input.row)) return null;
      const [{ n }] = await trx.$queryRaw<{ n: bigint }[]>`SELECT nextval('template_request_ref_seq') AS n`;
      const at = new Date();
      const req = await trx.templateRequest.create({
        data: {
          clientId: actor.client.id,
          userId: actor.userId,
          senderId: d.senderId,
          senderName: now.senderName!,
          senderType: d.senderType,
          awarenessClientName: d.awarenessClientName,
          templateName: d.templateName,
          templateDescription: d.templateDescription,
          content: d.content,
          variables: d.variables as unknown as Prisma.InputJsonValue,
          customerType: d.customerType,
          exceptions,
          status: "SUBMITTED",
          submittedAt: at,
          referenceNo: Number(n),
          locale: actor.locale,
          reviewStatus: "RECEIVED",
          notifyEmail: actor.notifyEmail ?? null,
          createdByAdminId: actor.adminId ?? null,
        },
        select: { id: true },
      });
      if (exceptions.length > 0 && imp.pledgeData) {
        await trx.requestAttachment.create({
          data: {
            requestId: req.id,
            kind: "PLEDGE",
            fileName: imp.pledgeName ?? "pledge.pdf",
            mimeType: "application/pdf",
            size: imp.pledgeData.length,
            sha256: imp.pledgeSha256 ?? "",
            data: new Uint8Array(imp.pledgeData),
            uploadedById: actor.userId,
          },
        });
      }
      await trx.requestStatusChange.create({
        data: {
          requestId: req.id,
          fromStatus: null,
          toStatus: "RECEIVED",
          createdAt: at,
          emailStatus: "SKIPPED",
          emailError: actor.sendSummary === false ? "admin-upload-silent" : "bulk-summary",
        },
      });
      await trx.requestImport.update({
        where: { id: imp.id },
        data: { result: [...list, { row: input.row, status: "created", referenceNo: Number(n) }] as unknown as Prisma.InputJsonValue },
      });
      return { referenceNo: Number(n) };
    });
    if (result) items.push({ ...base, status: "created", reference: referenceText(result.referenceNo) });
  }

  const after_ = await db.requestImport.findUnique({ where: { id: imp.id }, select: { result: true } });
  const outcomes = (after_?.result as unknown as ApplyOutcome[] | null) ?? [];
  const finished = stored.every((r) => outcomes.some((o) => o.row === r.input.row));
  if (finished) await finalize(imp.id, actor, outcomes);
  return { ok: true, done: progress(outcomes), total: creatable.size, finished, items };
}

/** آخر قالب سُجّل: تُعلَّم الدفعة مقدَّمة مرة واحدة ويُرسل ملخص البريد. */
async function finalize(importId: string, actor: Actor, outcomes: ApplyOutcome[]) {
  const claimed = await db.requestImport.updateMany({
    where: { id: importId, status: "PREVIEW" },
    data: { status: "APPLIED", finishedAt: new Date(), pledgeData: null },
  });
  if (claimed.count !== 1) return;
  const nos = outcomes.flatMap((o) => (o.status === "created" && o.referenceNo ? [o.referenceNo] : []));
  if (!nos.length) return;
  const rows = await db.templateRequest.findMany({
    where: { clientId: actor.client.id, referenceNo: { in: nos } },
    orderBy: { referenceNo: "asc" },
    select: { referenceNo: true, senderName: true, senderType: true, templateName: true, templateDescription: true, content: true, awarenessClientName: true },
  });
  const created = rows.map((r) => ({ ...r, referenceNo: r.referenceNo as number, senderType: r.senderType as string }));
  if (actor.sendSummary === false) return;
  after(() => sendImportSummary({ clientId: actor.client.id, userId: actor.userId, to: actor.notifyEmail ?? null, locale: actor.locale, created, skipped: outcomes.length - created.length }));
}
