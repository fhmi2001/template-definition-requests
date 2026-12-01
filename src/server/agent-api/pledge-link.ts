import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";

/** رابط مؤقت لتنزيل خطاب التعهد: يصدره الوكيل المصادَق (AGENT_API_TOKEN) ويصلح 10 دقائق لملف واحد فقط. */
const TTL_MS = 10 * 60 * 1000;
const sig = (id: string, exp: number) => createHmac("sha256", `pledge-link:${env().SESSION_SECRET}`).update(`${id}.${exp}`).digest("base64url");

export function signPledgeLink(attachmentId: string, now = Date.now()) {
  const exp = now + TTL_MS;
  return `${attachmentId}.${exp}.${sig(attachmentId, exp)}`;
}

/** يُرجع معرّف المرفق إن كان التوقيع سليماً ولم تنتهِ مدته. */
export function verifyPledgeLink(token: string, now = Date.now()): string | null {
  const [id, expRaw, given] = token.split(".");
  const exp = Number(expRaw);
  if (!id || !given || !Number.isFinite(exp) || exp < now) return null;
  const a = Buffer.from(given);
  const b = Buffer.from(sig(id, exp));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}
