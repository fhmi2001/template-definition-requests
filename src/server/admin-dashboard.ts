import "server-only";
import { db } from "@/server/db";

/**
 * بيانات لوحة المتابعة (الصفحة الرئيسية للإدارة). كل الأرقام من جداول المنصة كما هي:
 * حالات الطلبات (template_requests) وسجل تغيّر الحالة (request_status_changes).
 * الأيام تُحسب بتوقيت الرياض (UTC+3 ثابت، لا توقيت صيفي).
 */
const DAY = 86_400_000;
const RIYADH_OFFSET = 3 * 3_600_000;

export const DASHBOARD_RANGES = [7, 30, 90] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];
/** بعد كم يوماً يُعدّ الطلب متأخراً: «مستلم» لم يُرفع للمزوّد، و«مُرسل» بلا رد من المزوّد. */
export const LATE_RECEIVED_DAYS = 1;
export const LATE_SENT_DAYS = 5;

/** مفتاح اليوم بتوقيت الرياض: YYYY-MM-DD */
const dayKey = (d: Date) => new Date(d.getTime() + RIYADH_OFFSET).toISOString().slice(0, 10);
/** بداية اليوم بتوقيت الرياض (كلحظة UTC) */
const startOfRiyadhDay = (d: Date) => new Date(Math.floor((d.getTime() + RIYADH_OFFSET) / DAY) * DAY - RIYADH_OFFSET);
const startOfRiyadhMonth = (d: Date, shift = 0) => {
  const r = new Date(d.getTime() + RIYADH_OFFSET);
  return new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + shift, 1) - RIYADH_OFFSET);
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export type StageTime = { median: number | null; mean: number | null; n: number };
export type FlowPoint = { key: string; label: Date; incoming: number; done: number };
type LateItem = { id: string; referenceNo: number | null; clientName: string; senderName: string; since: Date | null };

export async function loadDashboard(range: DashboardRange) {
  const now = new Date();
  const rangeStart = new Date(startOfRiyadhDay(now).getTime() - (range - 1) * DAY);
  const monthStart = startOfRiyadhMonth(now);
  const prevMonthStart = startOfRiyadhMonth(now, -1);
  const lateReceivedBefore = new Date(now.getTime() - LATE_RECEIVED_DAYS * DAY);
  const lateSentBefore = new Date(now.getTime() - LATE_SENT_DAYS * DAY);
  const submitted = { status: "SUBMITTED" as const };
  const lateSelect = { id: true, referenceNo: true, senderName: true, submittedAt: true, reviewedAt: true, client: { select: { name: true } } };

  const [
    byStatus,
    oldestPending,
    monthApproved,
    monthRejected,
    prevApproved,
    prevRejected,
    monthIncoming,
    prevIncoming,
    lateReceivedCount,
    lateReceived,
    lateSentCount,
    lateSent,
    failedEmailCount,
    failedEmails,
    incomingRows,
    doneRows,
    decided,
  ] = await Promise.all([
    db.templateRequest.groupBy({ by: ["reviewStatus"], where: submitted, _count: { _all: true } }),
    db.templateRequest.findFirst({
      where: { ...submitted, reviewStatus: { in: ["RECEIVED", "UNDER_REVIEW"] } },
      orderBy: { submittedAt: "asc" },
      select: { id: true, submittedAt: true, referenceNo: true },
    }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "APPROVED", reviewedAt: { gte: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "REJECTED", reviewedAt: { gte: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "APPROVED", reviewedAt: { gte: prevMonthStart, lt: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "REJECTED", reviewedAt: { gte: prevMonthStart, lt: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, submittedAt: { gte: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, submittedAt: { gte: prevMonthStart, lt: monthStart } } }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "RECEIVED", submittedAt: { lt: lateReceivedBefore } } }),
    db.templateRequest.findMany({
      where: { ...submitted, reviewStatus: "RECEIVED", submittedAt: { lt: lateReceivedBefore } },
      orderBy: { submittedAt: "asc" },
      take: 5,
      select: lateSelect,
    }),
    db.templateRequest.count({ where: { ...submitted, reviewStatus: "UNDER_REVIEW", reviewedAt: { lt: lateSentBefore } } }),
    db.templateRequest.findMany({
      where: { ...submitted, reviewStatus: "UNDER_REVIEW", reviewedAt: { lt: lateSentBefore } },
      orderBy: { reviewedAt: "asc" },
      take: 5,
      select: lateSelect,
    }),
    db.requestStatusChange.count({ where: { emailStatus: "FAILED", createdAt: { gte: new Date(now.getTime() - 30 * DAY) } } }),
    db.requestStatusChange.findMany({
      where: { emailStatus: "FAILED", createdAt: { gte: new Date(now.getTime() - 30 * DAY) } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { createdAt: true, request: { select: lateSelect } },
    }),
    db.templateRequest.findMany({ where: { ...submitted, submittedAt: { gte: rangeStart } }, select: { submittedAt: true }, take: 20_000 }),
    db.requestStatusChange.findMany({
      where: { toStatus: { in: ["APPROVED", "REJECTED"] }, createdAt: { gte: rangeStart } },
      select: { createdAt: true },
      take: 20_000,
    }),
    db.templateRequest.findMany({
      where: { ...submitted, reviewStatus: { in: ["APPROVED", "REJECTED"] }, reviewedAt: { gte: rangeStart } },
      orderBy: { reviewedAt: "desc" },
      take: 3_000,
      select: { submittedAt: true, statusChanges: { orderBy: { createdAt: "asc" }, select: { toStatus: true, createdAt: true } } },
    }),
  ]);

  const counts = { RECEIVED: 0, UNDER_REVIEW: 0, APPROVED: 0, REJECTED: 0 };
  for (const g of byStatus) if (g.reviewStatus && g.reviewStatus in counts) counts[g.reviewStatus as keyof typeof counts] = g._count._all;

  // حركة الطلبات: الوارد (تاريخ التقديم) مقابل المنجز (قرار قبول أو رفض). 90 يوماً تُجمع أسبوعياً
  const bucketDays = range === 90 ? 7 : 1;
  const points: FlowPoint[] = [];
  const index = new Map<string, FlowPoint>();
  for (let i = 0; i < range; i++) {
    const day = new Date(rangeStart.getTime() + i * DAY);
    const bucketStart = new Date(rangeStart.getTime() + Math.floor(i / bucketDays) * bucketDays * DAY);
    let p = index.get(dayKey(bucketStart));
    if (!p) {
      p = { key: dayKey(bucketStart), label: bucketStart, incoming: 0, done: 0 };
      points.push(p);
    }
    index.set(dayKey(day), p);
  }
  for (const r of incomingRows) if (r.submittedAt) { const p = index.get(dayKey(r.submittedAt)); if (p) p.incoming++; }
  for (const r of doneRows) { const p = index.get(dayKey(r.createdAt)); if (p) p.done++; }

  // زمن الإنجاز للطلبات التي حُسمت في المدة: من سجل تغيّر الحالة الفعلي
  const toSent: number[] = [];
  const toDecision: number[] = [];
  const total: number[] = [];
  for (const r of decided) {
    if (!r.submittedAt) continue;
    const sent = r.statusChanges.find((c) => c.toStatus === "UNDER_REVIEW")?.createdAt;
    const decision = [...r.statusChanges].reverse().find((c) => c.toStatus === "APPROVED" || c.toStatus === "REJECTED")?.createdAt;
    if (!decision) continue;
    total.push((decision.getTime() - r.submittedAt.getTime()) / DAY);
    if (sent && sent <= decision) {
      toSent.push((sent.getTime() - r.submittedAt.getTime()) / DAY);
      toDecision.push((decision.getTime() - sent.getTime()) / DAY);
    }
  }
  const stage = (xs: number[]): StageTime => ({ median: median(xs), mean: mean(xs), n: xs.length });

  const late = (r: { id: string; referenceNo: number | null; senderName: string; client: { name: string } }, since: Date | null): LateItem => ({
    id: r.id,
    referenceNo: r.referenceNo,
    clientName: r.client.name,
    senderName: r.senderName,
    since,
  });

  return {
    now,
    counts,
    month: { approved: monthApproved, rejected: monthRejected, incoming: monthIncoming },
    prevMonth: { approved: prevApproved, rejected: prevRejected, incoming: prevIncoming },
    oldestPending: oldestPending?.submittedAt ? { id: oldestPending.id, days: Math.floor((now.getTime() - oldestPending.submittedAt.getTime()) / DAY) } : null,
    attention: {
      lateReceived: { count: lateReceivedCount, items: lateReceived.map((r) => late(r, r.submittedAt)) },
      lateSent: { count: lateSentCount, items: lateSent.map((r) => late(r, r.reviewedAt)) },
      failedEmails: { count: failedEmailCount, items: failedEmails.map((c) => late(c.request, c.createdAt)) },
    },
    flow: points,
    cycle: { toSent: stage(toSent), toDecision: stage(toDecision), total: stage(total) },
  };
}

export type DashboardData = Awaited<ReturnType<typeof loadDashboard>>;
