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
  /** التغطية داخل كل قطاع (حكومي، تجاري، خيري، بنوك)، القطاعات التي لها ترافيك فقط */
  sectors: SectorCoverage[];
  /** نسبة ترافيك لم يُعرف قطاعه (مرسل غير مسجّل في المنصة ولا طلبات لعميله) */
  unknownSectorShare: number;
};

export const SECTORS = ["Bank", "Government", "Private", "Charity"] as const;
export type Sector = (typeof SECTORS)[number];
export type SectorCoverage = {
  sector: Sector;
  /** حصة القطاع من كل ترافيك الشهر */
  shareOfTotal: number;
  /** نسب ترافيك القطاع نفسه: مجموعها 100 */
  registered: number;
  idle: number;
  outside: number;
  clients: number;
  registeredClients: number;
};

const pct1 = (n: number, total: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);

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
  const totalSms = coveredSms + idleSms + unmatchedSms;
  const registeredIds = new Set(coveredList.map((c) => c.clientId as string));
  const { sectors, unknownSms } = await sectorCoverage(month, ids, registeredIds, totalSms);

  return {
    month,
    totalSms,
    coveredSms,
    idleSms,
    unmatchedSms,
    clients: { total: rowsByClient.length + rowsByName.length, covered, idle: rowsByClient.length - covered, unmatched: rowsByName.length },
    topIdle: idle.slice(0, 10),
    topCovered: coveredList.slice(0, 10),
    sectors,
    unknownSectorShare: pct1(unknownSms, totalSms),
  };
}

/**
 * القطاع لكل سطر ترافيك: نوع العميل المسجّل على اسم المرسل في المنصة،
 * وإن لم يكن للمرسل نوع فالنوع الأكثر تكراراً في طلبات العميل نفسه.
 * «خارج المنصة» داخل القطاع = مرسل معروف القطاع لكن السطر لم يُربط بعميل.
 */
async function sectorCoverage(month: Date, clientIds: string[], registeredIds: Set<string>, totalSms: number) {
  type Row = { clientId: string | null; clientName: string; senderKey: string; _sum: { smsCount: bigint | null } };
  const rows = (await db.trafficRecord.groupBy({
    by: ["clientId", "clientName", "senderKey"],
    where: { month },
    _sum: { smsCount: true },
  })) as unknown as Row[];

  const keys = [...new Set(rows.map((r) => r.senderKey))];
  const [senders, requestTypes] = (await Promise.all([
    keys.length ? db.sender.findMany({ where: { nameKey: { in: keys } }, select: { nameKey: true, customerType: true } }) : [],
    clientIds.length
      ? db.templateRequest.groupBy({ by: ["clientId", "customerType"], where: { clientId: { in: clientIds }, customerType: { not: null } }, _count: { _all: true } })
      : [],
  ])) as unknown as [{ nameKey: string; customerType: string | null }[], { clientId: string; customerType: string; _count: { _all: number } }[]];

  const isSector = (v: string | null | undefined): v is Sector => !!v && (SECTORS as readonly string[]).includes(v);
  const senderSector = new Map(senders.filter((s) => isSector(s.customerType)).map((s) => [s.nameKey, s.customerType as Sector]));
  const clientSector = new Map<string, Sector>();
  const best = new Map<string, number>();
  for (const g of requestTypes) {
    if (!isSector(g.customerType) || g._count._all <= (best.get(g.clientId) ?? 0)) continue;
    best.set(g.clientId, g._count._all);
    clientSector.set(g.clientId, g.customerType);
  }

  const acc = new Map<Sector, { registered: number; idle: number; outside: number; clients: Set<string>; reg: Set<string> }>();
  let unknownSms = 0;
  for (const r of rows) {
    const sms = Number(r._sum.smsCount ?? 0);
    const sector = senderSector.get(r.senderKey) ?? (r.clientId ? clientSector.get(r.clientId) : undefined);
    if (!sector) {
      unknownSms += sms;
      continue;
    }
    const a = acc.get(sector) ?? { registered: 0, idle: 0, outside: 0, clients: new Set<string>(), reg: new Set<string>() };
    const key = r.clientId ?? `name:${r.clientName}`;
    a.clients.add(key);
    if (!r.clientId) a.outside += sms;
    else if (registeredIds.has(r.clientId)) {
      a.registered += sms;
      a.reg.add(key);
    } else a.idle += sms;
    acc.set(sector, a);
  }

  const sectors: SectorCoverage[] = SECTORS.filter((s) => acc.has(s)).map((s) => {
    const a = acc.get(s)!;
    const sum = a.registered + a.idle + a.outside;
    return {
      sector: s,
      shareOfTotal: pct1(sum, totalSms),
      registered: pct1(a.registered, sum),
      idle: pct1(a.idle, sum),
      outside: pct1(a.outside, sum),
      clients: a.clients.size,
      registeredClients: a.reg.size,
    };
  });
  return { sectors, unknownSms };
}
