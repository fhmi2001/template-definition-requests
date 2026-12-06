import "server-only";
import { hitRateLimit } from "@/server/auth/rate-limit";

/**
 * سقف إجمالي للمنصة كلها لحماية رصيد الإرسال من أي هجوم (حتى لو جاء من عناوين كثيرة).
 * اليومي هو المعتمد (SMS: 100، بريد: 400). الساعي نسبة منه لمنع استهلاك اليوم كله في ساعة؛ عدّله هنا إن لزم.
 */
export const SEND_CAPS = {
  sms: { day: 100, hour: 30 },
  email: { day: 400, hour: 120 },
} as const;

const HOUR = 60 * 60;
const DAY = 24 * HOUR;

/** يحسب إرسالاً واحداً مقابل السقف؛ false = تجاوز السقف فلا يُرسل شيء. */
export async function withinSendCap(kind: keyof typeof SEND_CAPS): Promise<boolean> {
  const cap = SEND_CAPS[kind];
  const [h, d] = await Promise.all([hitRateLimit(`cap:${kind}:hour`, cap.hour, HOUR), hitRateLimit(`cap:${kind}:day`, cap.day, DAY)]);
  const ok = h.allowed && d.allowed;
  if (!ok) console.error(`[otp] تم بلوغ سقف إرسال ${kind} (ساعي أو يومي): قد يكون هجوماً أو ضغطاً غير معتاد`);
  return ok;
}
