import "server-only";
import { Resend } from "resend";
import { env } from "@/server/env";
import { LOGO_ATTACHMENT } from "./logo";
import { noteSendOutcome, outboxState } from "@/lib/mail-rollup";
import { logEmail, type EmailLogInfo } from "./email-log";

type SendResult = { status: "SENT" | "FAILED" | "SKIPPED"; error?: string };

/**
 * يرسل بريداً عبر Resend (مع الشعار مرفقاً داخل الرسالة) ويعيد النتيجة بدل رمي خطأ، حتى يُسجَّل في سجل الطلب.
 * بدون مفتاح Resend (التطوير) يُطبع العنوان في الطرفية ويُسجَّل «لم يُرسل».
 */
export async function sendEmail(msg: { to: string; cc?: string[]; subject: string; html: string; text: string }, log?: EmailLogInfo): Promise<SendResult> {
  const result = await deliver(msg);
  // كل إرسال (ومنه رمز الدخول) يُبلغ صندوق الإشعارات: رفض «الحصة اليومية» يوقف الإشعارات حتى منتصف ليل UTC،
  // وأي إرسال ناجح يعني أن الحصة عادت. رمز الدخول نفسه لا يُؤجَّل ولا يُمنع أبداً.
  if (noteSendOutcome(outboxState(), result, new Date())) {
    console.warn(`[mail-outbox] Resend daily quota exhausted (seen on a send to ${msg.to.replace(/^[^@]*/, "***")}) — request notifications parked until the next UTC day`);
  }
  // تقرير الإيميلات (الإعدادات): نوع الإيميل وعميله وأرقام طلباته، دون نصه
  if (log) await logEmail(log, msg.cc?.length ? `${msg.to}, ${msg.cc.join(", ")}` : msg.to, msg.subject, result.status, result.error);
  return result;
}

async function deliver(msg: { to: string; cc?: string[]; subject: string; html: string; text: string }): Promise<SendResult> {
  const { RESEND_API_KEY, EMAIL_FROM, NODE_ENV, EMAIL_GATEWAY_URL, EMAIL_GATEWAY_KEY } = env();
  if (NODE_ENV !== "production") console.info(`[تطوير] بريد إلى ${msg.to}: ${msg.subject}`);
  if (EMAIL_GATEWAY_URL && EMAIL_GATEWAY_KEY) return sendViaGateway(msg, EMAIL_GATEWAY_URL, EMAIL_GATEWAY_KEY);
  if (!RESEND_API_KEY) return { status: "SKIPPED", error: "RESEND_API_KEY is not set" };
  try {
    const { error } = await new Resend(RESEND_API_KEY).emails.send({ from: EMAIL_FROM, ...msg, attachments: [LOGO_ATTACHMENT] });
    if (error) return { status: "FAILED", error: error.message.slice(0, 480) };
    return { status: "SENT" };
  } catch (err) {
    return { status: "FAILED", error: (err instanceof Error ? err.message : String(err)).slice(0, 480) };
  }
}

/** يرسل عبر بوابة البريد المركزية (POST /api/v1/send). البوابة تحدد عنوان المرسل ولا تقبل إلا مرفقات PDF. */
async function sendViaGateway(
  msg: { to: string; cc?: string[]; subject: string; html: string; text: string },
  url: string,
  key: string,
): Promise<SendResult> {
  // البوابة لا تعرف «نسخة إلى»: تقبل قائمة مستلمين في to، فتُضاف عناوين النسخة إليها
  const { cc, ...rest } = msg;
  const payload = { ...rest, to: cc?.length ? [msg.to, ...cc] : msg.to, reply_to: env().EMAIL_REPLY_TO };
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { status: "SENT" };
    const body = await res.text().catch(() => "");
    return { status: "FAILED", error: `gateway ${res.status}: ${body}`.slice(0, 480) };
  } catch (err) {
    return { status: "FAILED", error: (err instanceof Error ? err.message : String(err)).slice(0, 480) };
  }
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
