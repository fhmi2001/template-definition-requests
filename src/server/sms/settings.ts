import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { decryptSecret, encryptSecret, maskSecret } from "@/server/ai/crypto";

const schema = z.object({
  enabled: z.boolean().default(false),
  senderName: z.string().min(1).max(11).default("Deewan.sa"),
  tokenEnc: z.string().nullable().default(null),
});
export type SmsSettings = z.infer<typeof schema>;
const KEY = "sms";

export async function getSmsSettings(): Promise<SmsSettings> {
  const row = await db.appSetting.findUnique({ where: { key: KEY } });
  return schema.parse(row?.value ?? {});
}

export async function saveSmsSettings(patch: { enabled: boolean; senderName: string; token?: string | null }, adminId: string) {
  const cur = await getSmsSettings();
  const next: SmsSettings = schema.parse({
    enabled: patch.enabled,
    senderName: patch.senderName,
    tokenEnc: patch.token === undefined ? cur.tokenEnc : patch.token === null || patch.token === "" ? null : encryptSecret(patch.token.trim()),
  });
  await db.appSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: next as unknown as Prisma.InputJsonValue, updatedById: adminId },
    update: { value: next as unknown as Prisma.InputJsonValue, updatedById: adminId },
  });
  return next;
}

export const getSmsToken = (s: SmsSettings) => (s.tokenEnc ? decryptSecret(s.tokenEnc) : null);

/** يعمل التحقق عبر SMS فقط إن فُعّل وحُفظ التوكن. */
export const smsReady = (s: SmsSettings) => s.enabled && !!s.tokenEnc && !!getSmsToken(s);

export function publicSmsSettings(s: SmsSettings) {
  const tok = getSmsToken(s);
  return { enabled: s.enabled, senderName: s.senderName, tokenMasked: tok ? maskSecret(tok) : null, tokenBroken: !!s.tokenEnc && !tok };
}
