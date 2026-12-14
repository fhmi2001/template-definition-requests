import "server-only";
import { db } from "@/server/db";

export const TRAFFIC_STATUSES = ["registered", "idle", "outside"] as const;
export type TrafficStatus = (typeof TRAFFIC_STATUSES)[number];

export type TrafficReportRow = {
  key: string;
  name: string;
  clientId: string | null;
  /** نسبة العميل من رسائل الشهر، بمنزلتين عشريتين (العرض يقرّبها، وما دون 0.1 يظهر «أقل من 0.1%») */
  share: number;
  status: TrafficStatus;
  received: number;
  sent: number;
  approved: number;
  rejected: number;
  total: number;
};

export type TrafficReport = {
  months: Date[];
  month: Date;
  /** نسبة رسائل كل حالة من رسائل الشهر */
  shares: Record<TrafficStatus, number>;
  counts: Record<TrafficStatus, number>;
  rows: TrafficReportRow[];
};

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);

/**
 * عملاء شهر واحد مرتبون من الأعلى ترافيكاً، مع حالة تسجيل القوالب وعدد الطلبات المقدّمة لكل حالة.
 * «سجّل قوالبه» = قدّم طلباً واحداً على الأقل (أي وقت). month بصيغة YYYY-MM؛ الافتراضي آخر شهر مرفوع.
 */
export async function loadTrafficReport(month: string | null): Promise<TrafficReport | null> {
  const monthRows = (await db.trafficRecord.groupBy({ by: ["month"], orderBy: { month: "desc" } })) as unknown as { month: Date }[];
  if (!monthRows.length) return null;
  const months = monthRows.map((m) => m.month);
  const picked = month ? months.find((m) => m.toISOString().slice(0, 7) === month) : undefined;
  const current = picked ?? months[0];

  type Sum = { _sum: { smsCount: bigint | null } };
  const [byClient, byName] = (await Promise.all([
    db.trafficRecord.groupBy({ by: ["clientId"], where: { month: current, clientId: { not: null } }, _sum: { smsCount: true } }),
    db.trafficRecord.groupBy({ by: ["clientName"], where: { month: current, clientId: null }, _sum: { smsCount: true } }),
  ])) as unknown as [(Sum & { clientId: string })[], (Sum & { clientName: string })[]];

  const ids = byClient.map((r) => r.clientId);
  const [clients, requestCounts] = ids.length
    ? ((await Promise.all([
        db.client.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
        db.templateRequest.groupBy({ by: ["clientId", "reviewStatus"], where: { clientId: { in: ids }, status: "SUBMITTED" }, _count: { _all: true } }),
      ])) as unknown as [{ id: string; name: string }[], { clientId: string; reviewStatus: string | null; _count: { _all: number } }[]])
    : [[], []];
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const perClient = new Map<string, { RECEIVED: number; UNDER_REVIEW: number; APPROVED: number; REJECTED: number; all: number }>();
  for (const g of requestCounts) {
    const c = perClient.get(g.clientId) ?? { RECEIVED: 0, UNDER_REVIEW: 0, APPROVED: 0, REJECTED: 0, all: 0 };
    if (g.reviewStatus && g.reviewStatus in c) c[g.reviewStatus as "RECEIVED"] += g._count._all;
    c.all += g._count._all;
    perClient.set(g.clientId, c);
  }

  const raw: (Omit<TrafficReportRow, "share"> & { sms: number })[] = [];
  for (const r of byClient) {
    const c = perClient.get(r.clientId);
    raw.push({
      key: r.clientId,
      name: names.get(r.clientId) ?? "—",
      clientId: r.clientId,
      sms: Number(r._sum.smsCount ?? 0),
      status: c && c.all > 0 ? "registered" : "idle",
      received: c?.RECEIVED ?? 0,
      sent: c?.UNDER_REVIEW ?? 0,
      approved: c?.APPROVED ?? 0,
      rejected: c?.REJECTED ?? 0,
      total: c?.all ?? 0,
    });
  }
  for (const r of byName) {
    raw.push({ key: `name:${r.clientName}`, name: r.clientName, clientId: null, sms: Number(r._sum.smsCount ?? 0), status: "outside", received: 0, sent: 0, approved: 0, rejected: 0, total: 0 });
  }
  raw.sort((a, b) => b.sms - a.sms);

  const total = raw.reduce((s, r) => s + r.sms, 0);
  const smsBy = { registered: 0, idle: 0, outside: 0 };
  const counts = { registered: 0, idle: 0, outside: 0 };
  for (const r of raw) {
    smsBy[r.status] += r.sms;
    counts[r.status]++;
  }
  return {
    months,
    month: current,
    shares: { registered: pct(smsBy.registered, total), idle: pct(smsBy.idle, total), outside: pct(smsBy.outside, total) },
    counts,
    // الأرقام المطلقة لا تخرج من هنا: التقرير يعرض النسب فقط
    rows: raw.map(({ sms, ...r }) => ({ ...r, share: total ? Math.round((sms / total) * 10000) / 100 : 0 })),
  };
}

/** نسبة عميل للعرض: منزلة عشرية واحدة، وما دون 0.1% يظهر كذلك بدل صفر. */
export const formatShare = (share: number) => (share > 0 && share < 0.1 ? "<0.1%" : `${share.toFixed(1)}%`);
