import "server-only";
import { db } from "@/server/db";
import { maskMobile } from "@/lib/mobile";
import { getSmsSettings, getSmsToken } from "./settings";

const ENDPOINT = "https://apis.deewan.sa/sms/v1/messages";

/** نص رسالة الرمز كما اعتُمد. */
export const otpSmsText = (code: string) => `your OTP to login to Deewan portal is ${code} . Don't Share`;

export type SmsResult = { ok: true; messageId: string | null } | { ok: false; error: string };

/**
 * يرسل رسالة واحدة عبر Deewan SMS ويسجّل النتيجة في sms_logs (بدون الرمز ونص الرسالة).
 * لا يرمي أخطاء: يعيد النتيجة دائماً.
 */
export async function sendSms(opts: { to: string; text: string; purpose: "login" | "test"; email?: string | null; ip?: string }): Promise<SmsResult> {
  const started = Date.now();
  let result: SmsResult;
  let replyCode: number | null = null;
  try {
    const settings = await getSmsSettings();
    const token = getSmsToken(settings);
    if (!token) {
      result = { ok: false, error: "no-token" };
    } else {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ messageText: opts.text, senderName: settings.senderName, messageType: "text", recipients: opts.to }),
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as {
        replyCode?: number;
        replyMessage?: string;
        data?: { SentSMSIDs?: { SMSId?: string }[]; InvalidRecipients?: string };
      } | null;
      replyCode = typeof body?.replyCode === "number" ? body.replyCode : null;
      const id = body?.data?.SentSMSIDs?.[0]?.SMSId ?? null;
      if (res.ok && replyCode === 0 && id && !body?.data?.InvalidRecipients) {
        result = { ok: true, messageId: id };
      } else {
        result = { ok: false, error: `HTTP ${res.status}${replyCode !== null ? ` / ${replyCode}` : ""}${body?.replyMessage ? ` ${body.replyMessage}` : ""}`.slice(0, 280) };
      }
    }
  } catch (err) {
    result = { ok: false, error: (err instanceof Error ? err.name : "error").slice(0, 100) };
  }

  try {
    await db.smsLog.create({
      data: {
        purpose: opts.purpose,
        email: opts.email ?? null,
        mobileMasked: maskMobile(opts.to),
        status: result.ok ? "sent" : "failed",
        providerMessageId: result.ok ? result.messageId : null,
        replyCode,
        error: result.ok ? null : result.error,
        latencyMs: Date.now() - started,
        requestIp: opts.ip ?? null,
      },
    });
  } catch (err) {
    console.error("[sms] تعذّر تسجيل الرسالة", err);
  }
  return result;
}
