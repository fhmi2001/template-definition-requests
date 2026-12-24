import "server-only";
import ExcelJS from "exceljs";
import { db } from "@/server/db";
import { plainCell } from "@/server/import/normalize";
import { referenceText } from "@/server/requests";
import { REJECTION_REASON_MAX } from "@/lib/review-status";

/**
 * Status sync from STC's «Template Request Report» (exported from sms.stc.com.sa).
 * Matching is by STC's Request Id, which the platform keeps as the request's authorityRef.
 * - PendingApproval: nothing.
 * - Completed: a «مُرسل» request becomes «مقبول».
 * - Rejected: a «مُرسل» request becomes «مرفوض» once its reason is written (here, or by the sync script).
 * Anything else is listed, never changed.
 * STC's own export has no reason. The sync script (--rejected) adds a «Rejection Reason» column to the same file:
 * the reason, then its English translation on a line that starts with «EN: ». It pre-fills the reason box.
 */
export const STC_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const STC_FILE_MAX_ROWS = 20_000;

const HEADERS = { id: "request id", status: "request status", sender: "sender name", template: "template name", reason: "rejection reason" } as const;

export type StcRow = { stcId: string; stcStatus: string; sender: string; templateName: string; reason: string };
export type PlanItem = { id: string; ref: string; client: string; sender: string; templateName: string; stcId: string };
export type Plan = {
  total: number;
  pending: number;
  approve: PlanItem[];
  reject: (PlanItem & { reason: string })[];
  done: number;
  conflicts: (PlanItem & { platformStatus: string; stcStatus: string })[];
  notFound: StcRow[];
  unknownStatus: number;
};

export class StcFileError extends Error {}

/** A reason over the platform's limit loses its English part first, then its tail, so one long cell never blocks the whole batch. */
export function fitReason(raw: string): string {
  const text = raw.replace(/\r\n?/g, "\n").trim();
  if (text.length <= REJECTION_REASON_MAX) return text;
  return text.split("\nEN: ")[0].slice(0, REJECTION_REASON_MAX).trim();
}

export async function readStcReport(buf: ArrayBuffer): Promise<StcRow[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch {
    throw new StcFileError("stc.err.read");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new StcFileError("stc.err.read");
  const head = new Map<string, number>();
  ws.getRow(1).eachCell((cell, col) => head.set(String(plainCell(cell.value) ?? "").trim().toLowerCase(), col));
  const col = (h: string) => head.get(h);
  if (!col(HEADERS.id) || !col(HEADERS.status)) throw new StcFileError("stc.err.columns");
  if (ws.rowCount - 1 > STC_FILE_MAX_ROWS) throw new StcFileError("stc.err.tooMany");
  const rows: StcRow[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (h: string) => {
      const c = col(h);
      return c ? String(plainCell(row.getCell(c).value) ?? "").trim() : "";
    };
    const stcId = get(HEADERS.id).toUpperCase();
    if (!stcId) continue;
    rows.push({ stcId, stcStatus: get(HEADERS.status), sender: get(HEADERS.sender), templateName: get(HEADERS.template), reason: fitReason(get(HEADERS.reason)) });
  }
  if (!rows.length) throw new StcFileError("stc.err.empty");
  return rows;
}

export async function buildPlan(rows: StcRow[]): Promise<Plan> {
  const plan: Plan = { total: rows.length, pending: 0, approve: [], reject: [], done: 0, conflicts: [], notFound: [], unknownStatus: 0 };
  const decided = rows.filter((r) => {
    const s = r.stcStatus.toLowerCase();
    if (s === "pendingapproval") plan.pending++;
    else if (s !== "completed" && s !== "rejected") plan.unknownStatus++;
    return s === "completed" || s === "rejected";
  });
  if (!decided.length) return plan;
  const found = await db.templateRequest.findMany({
    where: { authorityRef: { in: [...new Set(decided.map((r) => r.stcId))] }, status: "SUBMITTED" },
    select: { id: true, referenceNo: true, reviewStatus: true, authorityRef: true, senderName: true, templateName: true, client: { select: { name: true } } },
  });
  const byRef = new Map<string, typeof found>();
  for (const f of found) {
    const k = (f.authorityRef ?? "").toUpperCase();
    byRef.set(k, [...(byRef.get(k) ?? []), f]);
  }
  for (const r of decided) {
    const matches = byRef.get(r.stcId) ?? [];
    const approved = r.stcStatus.toLowerCase() === "completed";
    if (!matches.length) {
      plan.notFound.push(r);
      continue;
    }
    for (const m of matches) {
      const item: PlanItem = { id: m.id, ref: referenceText(m.referenceNo), client: m.client.name, sender: m.senderName, templateName: m.templateName ?? "—", stcId: r.stcId };
      const target = approved ? "APPROVED" : "REJECTED";
      if (m.reviewStatus === target) plan.done++;
      // The same STC Id on two platform requests: never guess which one STC meant
      else if (matches.length > 1 || m.reviewStatus !== "UNDER_REVIEW")
        plan.conflicts.push({ ...item, platformStatus: m.reviewStatus ?? "", stcStatus: r.stcStatus });
      else if (approved) plan.approve.push(item);
      else plan.reject.push({ ...item, reason: r.reason });
    }
  }
  const byRefNo = (a: PlanItem, b: PlanItem) => a.ref.localeCompare(b.ref);
  plan.approve.sort(byRefNo);
  plan.reject.sort(byRefNo);
  return plan;
}
