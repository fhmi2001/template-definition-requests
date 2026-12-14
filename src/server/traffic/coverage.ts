import "server-only";
import { db } from "@/server/db";

export type TrafficCoverage = {
  month: Date;
  totalSms: number;
  /** رسائل عملاء قدّموا طلب قالب واحداً على الأقل */
  coveredSms: number;
  /** رسائل عملاء مربوطين بالمنصة لم يقدّموا أي طلب */
  idleSms: number;
  /** رسائل أسطر لم تُربط بعميل في المنصة */
  unmatchedSms: number;
  clients: { total: number; covered: number; idle: number; unmatched: number };
  /** أكبر العملاء حجماً بلا طلبات (مربوطون وغير مربوطين) */
  topIdle: { name: string; clientId: string | null; sms: number }[];
  /** أكبر العملاء حجماً ممن قدّموا طلبات */
  topCovered: { name: string; clientId: string | null; sms: number }[];
};

/**
 * تغطية الترافيك لآخر شهر مرفوع: كم من حجم الرسائل يعود لعملاء سجّلوا قوالبهم في المنصة.
 * «سجّل قوالبه» = قدّم طلباً واحداً على الأقل (أي وقت). يعيد null إن لم يُرفع ملف بعد.
 */
export async function loadTrafficCoverage(): Promise<TrafficCoverage | null> {
  const latest = await db.trafficRecord.findFirst({ orderBy: { month: "desc" }, select: { month: true } });
  if (!latest) return null;
  const month = latest.month;

  const [byClient, unmatchedByName] = await Promise.all([
    db.trafficRecord.groupBy({ by: ["clientId"], where: { month, clientId: { not: null } }, _sum: { smsCount: true } }),
    db.trafficRecord.groupBy({ by: ["clientName"], where: { month, clientId: null }, _sum: { smsCount: true } }),
  ]);
  type Sum = { _sum: { smsCount: bigint | null } };
  const rowsByClient = byClient as unknown as (Sum & { clientId: string })[];
  const rowsByName = unmatchedByName as unknown as (Sum & { clientName: string })[];
  const ids = rowsByClient.map((r) => r.clientId);
  const clients = ids.length
    ? await db.client.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, _count: { select: { requests: { where: { status: "SUBMITTED" } } } } },
      })
    : [];
  type ClientInfo = { id: string; name: string; _count: { requests: number } };
  const info = new Map((clients as ClientInfo[]).map((c) => [c.id, c]));

  let coveredSms = 0;
  let idleSms = 0;
  let covered = 0;
  const idle: TrafficCoverage["topIdle"] = [];
  const coveredList: TrafficCoverage["topCovered"] = [];
  for (const r of rowsByClient) {
    const sms = Number(r._sum.smsCount ?? 0);
    const c = info.get(r.clientId as string);
    if (c && c._count.requests > 0) {
      coveredSms += sms;
      covered++;
      coveredList.push({ name: c.name, clientId: r.clientId, sms });
    } else {
      idleSms += sms;
      idle.push({ name: c?.name ?? "—", clientId: r.clientId, sms });
    }
  }
  let unmatchedSms = 0;
  for (const r of rowsByName) {
    const sms = Number(r._sum.smsCount ?? 0);
    unmatchedSms += sms;
    idle.push({ name: r.clientName, clientId: null, sms });
  }
  idle.sort((a, b) => b.sms - a.sms);
  coveredList.sort((a, b) => b.sms - a.sms);

  return {
    month,
    totalSms: coveredSms + idleSms + unmatchedSms,
    coveredSms,
    idleSms,
    unmatchedSms,
    clients: { total: rowsByClient.length + rowsByName.length, covered, idle: rowsByClient.length - covered, unmatched: rowsByName.length },
    topIdle: idle.slice(0, 10),
    topCovered: coveredList.slice(0, 10),
  };
}
