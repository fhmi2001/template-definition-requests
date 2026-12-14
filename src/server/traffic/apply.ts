import "server-only";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import type { TrafficRow } from "@/server/traffic/read";

/** مفتاح مطابقة اسم العميل: أحرف صغيرة، والشرطات والشرطات السفلية والنقاط والأقواس مسافة واحدة. */
export const clientMatchKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_\-.,()&/\\|'"]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export type UnmatchedClient = { clientName: string; senders: string[]; sms: number };

/**
 * يربط كل سطر بعميل المنصة: باسم العميل أولاً، ثم باسم المرسل المسجّل لعميل.
 * يعيد معرّف العميل لكل سطر (أو null) وقائمة العملاء غير المربوطين مرتبة بعدد الرسائل.
 */
export async function matchTrafficRows(rows: TrafficRow[]) {
  const [clients, senders] = await Promise.all([
    db.client.findMany({ select: { id: true, name: true } }),
    db.sender.findMany({ where: { clientId: { not: null } }, select: { nameKey: true, clientId: true } }),
  ]);
  const byName = new Map<string, string>();
  for (const c of clients as { id: string; name: string }[]) {
    const k = clientMatchKey(c.name);
    // اسم مكرر عند أكثر من عميل: لا يُربط به حتى لا يُنسب الترافيك لعميل خطأ
    byName.set(k, byName.has(k) && byName.get(k) !== c.id ? "" : c.id);
  }
  const bySender = new Map<string, string>(senders.map((s: { nameKey: string; clientId: string | null }) => [s.nameKey.toLowerCase(), s.clientId as string]));

  const clientIds: (string | null)[] = rows.map((r) => byName.get(clientMatchKey(r.clientName)) || bySender.get(r.senderKey) || null);

  const unmatchedMap = new Map<string, UnmatchedClient>();
  rows.forEach((r, i) => {
    if (clientIds[i]) return;
    const u = unmatchedMap.get(r.clientName) ?? { clientName: r.clientName, senders: [], sms: 0 };
    if (!u.senders.includes(r.senderName) && u.senders.length < 10) u.senders.push(r.senderName);
    u.sms += r.sms;
    unmatchedMap.set(r.clientName, u);
  });
  const unmatched = [...unmatchedMap.values()].sort((a, b) => b.sms - a.sms);
  return { clientIds, unmatched, matched: clientIds.filter(Boolean).length };
}

const CHUNK = 1000;

/** يستبدل أسطر الأشهر الموجودة في الملف بأسطره، داخل معاملة واحدة. */
export async function saveTraffic(opts: {
  rows: TrafficRow[];
  clientIds: (string | null)[];
  months: string[];
  importData: { fileName: string; fileSha256: string; uploadedById: string; matchedRows: number; unmatched: unknown; issues: unknown };
}) {
  const monthDates = opts.months.map((m) => new Date(`${m}T00:00:00Z`));
  return db.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const imp = await tx.trafficImport.create({
        data: {
          fileName: opts.importData.fileName,
          fileSha256: opts.importData.fileSha256,
          uploadedById: opts.importData.uploadedById,
          months: monthDates,
          rows: opts.rows.length,
          matchedRows: opts.importData.matchedRows,
          unmatched: opts.importData.unmatched as object,
          issues: opts.importData.issues as object,
        },
        select: { id: true },
      });
      const replaced = await tx.trafficRecord.deleteMany({ where: { month: { in: monthDates } } });
      for (let i = 0; i < opts.rows.length; i += CHUNK) {
        await tx.trafficRecord.createMany({
          data: opts.rows.slice(i, i + CHUNK).map((r, j) => ({
            month: new Date(`${r.month}T00:00:00Z`),
            senderName: r.senderName,
            senderKey: r.senderKey,
            clientName: r.clientName,
            clientId: opts.clientIds[i + j],
            smsCount: BigInt(r.sms),
            revenue: r.revenue.toFixed(4),
            importId: imp.id,
          })),
        });
      }
      return { importId: imp.id, replaced: replaced.count };
    },
    { timeout: 120_000 },
  );
}
