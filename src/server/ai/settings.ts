import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto";

export const AI_MODES = ["advisory", "blocking"] as const;
export const AI_SCOPES = ["sensitive", "all"] as const;

/** نماذج مقترحة؛ الحقل نصي حر كذلك لتجنب ارتباط النظام بأسماء قد تتغير. */
export const AI_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"] as const;

const schema = z.object({
  enabled: z.boolean().default(false),
  model: z.string().min(3).max(60).default("claude-haiku-5-5"),
  /** advisory: يظهر تنبيه للعميل ويستطيع المتابعة. blocking: يمنع التقديم حتى يُعالج */
  mode: z.enum(AI_MODES).default("advisory"),
  /** sensitive: رسائل التحقق OTP والمعاملات المالية فقط. all: كل القوالب */
  scope: z.enum(AI_SCOPES).default("sensitive"),
  /** سقف شهري بالدولار؛ 0 = بلا سقف */
  monthlyBudgetUsd: z.number().min(0).max(100000).default(20),
  /** أسعار لكل مليون رمز بالدولار: تُراجع من صفحة أسعار Anthropic الرسمية */
  priceInPerM: z.number().min(0).max(1000).default(1),
  priceOutPerM: z.number().min(0).max(1000).default(5),
  usdToSar: z.number().min(0.1).max(100).default(3.75),
  /** معرّف مساحة العمل في Anthropic (wrkspc_…): يلزم إن كان المفتاح غير مرتبط بمساحة عمل */
  workspaceId: z.string().max(80).default(""),
  tokenEnc: z.string().nullable().default(null),
});
export type AiSettings = z.infer<typeof schema>;
const KEY = "ai";

export async function getAiSettings(): Promise<AiSettings> {
  const row = await db.appSetting.findUnique({ where: { key: KEY } });
  return schema.parse(row?.value ?? {});
}

export async function saveAiSettings(patch: Partial<Omit<AiSettings, "tokenEnc">> & { token?: string | null }, adminId: string) {
  const cur = await getAiSettings();
  const { token, ...rest } = patch;
  const next: AiSettings = schema.parse({
    ...cur,
    ...rest,
    tokenEnc: token === undefined ? cur.tokenEnc : token === null || token === "" ? null : encryptSecret(token.trim()),
  });
  await db.appSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: next as unknown as Prisma.InputJsonValue, updatedById: adminId },
    update: { value: next as unknown as Prisma.InputJsonValue, updatedById: adminId },
  });
  return next;
}

export const getAiToken = (s: AiSettings) => (s.tokenEnc ? decryptSecret(s.tokenEnc) : null);

/** ما يُعرض في الواجهة: الرمز مقنّع دائماً ولا يُرسَل كاملاً للمتصفح. */
export function publicAiSettings(s: AiSettings) {
  const tok = getAiToken(s);
  return { ...s, tokenEnc: undefined, tokenMasked: tok ? maskSecret(tok) : null, tokenBroken: !!s.tokenEnc && !tok };
}
