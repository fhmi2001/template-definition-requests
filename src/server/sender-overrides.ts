import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { isSenderDataKey, type SenderDataKey } from "@/lib/sender-fields";

type Tx = Prisma.TransactionClient | typeof db;

/**
 * جدول sender_overrides يأتي مع migration ‏20261222010000_sender_overrides.
 * قبل تطبيقه تعمل الصفحات كالمعتاد: لا حقول معدّلة، والتعديل يعيد رسالة واضحة.
 * داخل transaction لا يُجرَّب الاستعلام ثم يُلتقط خطؤه، لأن الخطأ يُفسد الـ transaction كلها،
 * فنسأل أولاً هل الجدول موجود.
 */
export async function overridesReady(tx: Tx = db): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public.sender_overrides') IS NOT NULL AS ok`;
  return !!row?.ok;
}

/** الحقول المعدّلة يدوياً لكل مرسل. */
export async function loadOverrides(senderIds: string[] | null, tx: Tx = db): Promise<Map<string, Set<SenderDataKey>>> {
  const out = new Map<string, Set<SenderDataKey>>();
  if (senderIds?.length === 0) return out;
  if (!(await overridesReady(tx))) return out;
  const rows = await tx.senderOverride.findMany({
    where: senderIds ? { senderId: { in: senderIds } } : undefined,
    select: { senderId: true, field: true },
  });
  for (const r of rows) {
    if (!isSenderDataKey(r.field)) continue;
    const set = out.get(r.senderId) ?? new Set<SenderDataKey>();
    set.add(r.field);
    out.set(r.senderId, set);
  }
  return out;
}
