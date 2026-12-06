import "server-only";
import { after } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { IMPORT_TTL_HOURS, type ApplyOutcome, type RowResult } from "@/lib/request-import";
import { sendImportSummary } from "@/server/email/import-summary";
import type { MessageKey } from "@/i18n/translate";
import { loadContext, validateRows } from "./validate";

export const importIsExpired = (createdAt: Date) => Date.now() - createdAt.getTime() > IMPORT_TTL_HOURS * 3600_000;

type Actor = { userId: string; client: { id: string; name: string }; locale: string };

/**
 * يقدّم الصفوف المجتازة كطلبات «مستلمة» بنفس مسار المنصة (السقف اليومي، رقم المرجع، سجل الحالة، البريد).
 * يعيد فحص كل صف عند التقديم لأن البيانات قد تتغير بعد المعاينة (مرسل، طلب مطابق جديد).
 */
export async function applyRequestImport(importId: string, actor: Actor): Promise<{ ok: true; outcomes: ApplyOutcome[] } | { ok: false; error: MessageKey }> {
  const imp = await db.requestImport.findFirst({ where: { id: importId, clientId: actor.client.id } });
  if (!imp || imp.status !== "PREVIEW") return { ok: false, error: "ri.err.notPreview" };
  if (importIsExpired(imp.createdAt)) return { ok: false, error: "ri.err.expired" };

  const stored = imp.rows as unknown as RowResult[];
  if (stored.some((r) => r.verdict === "pending" || r.aiPending)) return { ok: false, error: "ri.err.notChecked" };
  const hasPledge = !!imp.pledgeData;
  if (!hasPledge && stored.some((r) => r.verdict === "needsPledge")) return { ok: false, error: "ri.err.pledgeRequired" };

  // أخذ الدفعة: لا تُقدَّم مرتين مهما تكرر الضغط
  const claimed = await db.requestImport.updateMany({ where: { id: imp.id, status: "PREVIEW" }, data: { status: "APPLIED" } });
  if (claimed.count !== 1) return { ok: false, error: "ri.err.notPreview" };

  const candidates = stored.filter((r) => r.verdict !== "fail" && r.verdict !== "needsName");
  const fresh = await validateRows(await loadContext(actor.client), candidates.map((r) => r.input));
  const freshByRow = new Map(fresh.map((r) => [r.input.row, r]));

  const outcomes: ApplyOutcome[] = [];
  const created: { referenceNo: number; senderName: string; senderType: string; templateName: string }[] = [];
  for (const row of stored) {
    if (row.verdict === "needsName") {
      outcomes.push({ row: row.input.row, status: "skipped", reason: { level: "warning", k: "ri.note.needsName" } });
      continue;
    }
    if (row.verdict === "fail") {
      outcomes.push({ row: row.input.row, status: "skipped", reason: { level: "error", k: "ri.res.failed" } });
      continue;
    }
    const now = freshByRow.get(row.input.row);
    if (!now || now.verdict === "fail" || !now.data) {
      const why = now?.notes.find((n) => n.level === "error");
      outcomes.push({ row: row.input.row, status: "skipped", reason: why ?? { level: "error", k: "ri.res.failed" } });
      continue;
    }
    if (now.verdict === "needsPledge" && !hasPledge) {
      outcomes.push({ row: row.input.row, status: "skipped", reason: { level: "error", k: "ri.err.pledgeRequired" } });
      continue;
    }
    const d = now.data;
    const exceptions = now.exceptions ?? [];
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.client.id}))`;
      const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('template_request_ref_seq') AS n`;
      const at = new Date();
      const req = await tx.templateRequest.create({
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
        },
        select: { id: true },
      });
      if (exceptions.length > 0 && imp.pledgeData) {
        await tx.requestAttachment.create({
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
      await tx.requestStatusChange.create({
        data: { requestId: req.id, fromStatus: null, toStatus: "RECEIVED", createdAt: at, emailStatus: "SKIPPED", emailError: "bulk-summary" },
      });
      return { referenceNo: Number(n) };
    });
    outcomes.push({ row: row.input.row, status: "created", referenceNo: result.referenceNo });
    created.push({ referenceNo: result.referenceNo, senderName: now.senderName!, senderType: d.senderType, templateName: d.templateName });
  }

  await db.requestImport.update({
    where: { id: imp.id },
    data: { result: outcomes as unknown as Prisma.InputJsonValue, finishedAt: new Date(), pledgeData: null },
  });
  if (created.length) after(() => sendImportSummary({ clientId: actor.client.id, userId: actor.userId, locale: actor.locale, created, skipped: outcomes.length - created.length }));
  return { ok: true, outcomes };
}
