"use server";

import { runLogged } from "@/server/app-log";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { requestMeta } from "@/server/http-meta";
import { hitRateLimit, waitText } from "@/server/auth/rate-limit";
import {
  OTP_RESEND_COOLDOWN_SEC,
  OTP_TTL_SEC,
  generateOtpCode,
  hashOtp,
  otpMatches,
  reserveOtpAttempt,
} from "@/server/auth/otp";
import {
  clearPendingOtpEmail,
  createUserSession,
  clearUserCookie,
  destroySession,
  getPendingOtpEmail,
  setPendingOtpEmail,
} from "@/server/auth/session";
import { EmailSendError, sendOtpEmail } from "@/server/email/otp-email";
import { getSmsSettings, smsReady } from "@/server/sms/settings";
import { withinSendCap } from "@/server/auth/send-caps";
import { otpSmsText, sendSms } from "@/server/sms/send";
import { emailSchema, otpCodeSchema } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";
import { getT } from "@/i18n/server";
import { getUserSession } from "@/server/auth/dal";
import { purgeAbandonedDrafts, purgeBehalfDrafts } from "@/server/requests";

type IssueResult = { ok: true } | { ok: false; state: ActionState };

/** يتحقق من التسجيل وحد المحاولات، ثم يولّد الرمز ويرسله. */
async function issueOtp(email: string, opts: { reuseRecent: boolean; channel?: "email" | "sms" }): Promise<IssueResult> {
  const channel = opts.channel ?? "email";
  const { ip } = await requestMeta();
  const { t, locale } = await getT();

  const byIp = await hitRateLimit(`otp:ip:${ip}`, 20, 15 * 60);
  if (!byIp.allowed) {
    return { ok: false, state: { error: t("auth.tooManyDevice", { wait: waitText(byIp.retryAfterSec, t) }), tone: "warning" } };
  }

  // البريد غير المسجّل: الرد نفسه تماماً (لا يكشف التسجيل) لكن لا يُرسل له شيء
  const user = await db.user.findUnique({ where: { email }, include: { client: true } });
  const registered = !!user && user.isActive && user.client.isActive;

  // SMS: يلزم جوال مسجّل وتفعيل الخدمة، وحد أدق (يكلّف رصيداً)
  if (channel === "sms") {
    if (!registered || !user?.mobile || !smsReady(await getSmsSettings())) {
      return { ok: false, state: { error: t("auth.smsUnavailable"), tone: "warning", values: { email } } };
    }
    const bySms = await hitRateLimit(`sms:email:${email}`, 3, 15 * 60);
    const bySmsIp = await hitRateLimit(`sms:ip:${ip}`, 10, 15 * 60);
    if (!bySms.allowed || !bySmsIp.allowed) {
      const wait = Math.max(bySms.allowed ? 0 : bySms.retryAfterSec, bySmsIp.allowed ? 0 : bySmsIp.retryAfterSec);
      return { ok: false, state: { error: t("auth.tooManyEmail", { wait: waitText(wait, t) }), tone: "warning", values: { email } } };
    }
  }

  const byEmail = await hitRateLimit(`otp:email:${email}`, 5, 15 * 60);
  if (!byEmail.allowed) {
    return { ok: false, state: { error: t("auth.tooManyEmail", { wait: waitText(byEmail.retryAfterSec, t) }), tone: "warning", values: { email } } };
  }

  // رمز أُرسل قبل أقل من دقيقة: لا نرسل غيره
  const latest = await db.otpCode.findFirst({
    where: { email, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (latest && latest.expiresAt > new Date()) {
    const ageSec = (Date.now() - latest.createdAt.getTime()) / 1000;
    if (ageSec < OTP_RESEND_COOLDOWN_SEC) {
      if (opts.reuseRecent && channel === "email") return { ok: true }; // نفس الرمز ما زال صالحاً، ننتقل لشاشة الإدخال
      const wait = Math.ceil(OTP_RESEND_COOLDOWN_SEC - ageSec);
      return { ok: false, state: { error: t("auth.waitBeforeNew", { wait: waitText(wait, t) }), tone: "info" } };
    }
  }

  // سقف إجمالي لرصيد الإرسال (المسجّلون فقط؛ غير المسجّل لا يُرسل له شيء فلا يستهلك الرصيد)
  if (registered && !(await withinSendCap(channel === "sms" ? "sms" : "email"))) {
    return { ok: false, state: { error: t("auth.busy"), tone: "warning", values: { email } } };
  }

  const code = generateOtpCode();
  const now = new Date();
  const [, otp] = await db.$transaction([
    // أي رمز سابق لم يُستخدم يُلغى
    db.otpCode.updateMany({ where: { email, consumedAt: null }, data: { consumedAt: now } }),
    db.otpCode.create({
      data: {
        email,
        codeHash: hashOtp(email, code),
        expiresAt: new Date(now.getTime() + OTP_TTL_SEC * 1000),
        requestIp: ip,
      },
    }),
  ]);

  if (!registered) return { ok: true }; // رمز وهمي بلا إرسال: الشاشة التالية متطابقة

  if (channel === "sms") {
    const sent = await sendSms({ to: user!.mobile as string, text: otpSmsText(code), purpose: "login", email, ip });
    if (!sent.ok) {
      await db.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
      console.error("[otp] فشل إرسال SMS", sent.error);
      return { ok: false, state: { error: t("auth.smsFailed"), values: { email } } };
    }
    return { ok: true };
  }

  try {
    await sendOtpEmail(email, code, locale);
  } catch (err) {
    await db.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
    console.error("[otp] فشل إرسال البريد", err instanceof EmailSendError ? err.message : err);
    return { ok: false, state: { error: t("auth.sendFailed"), values: { email } } };
  }
  return { ok: true };
}

/** شاشة البريد: يتحقق أن البريد مسجّل ثم يرسل الرمز. */
async function requestOtpActionImpl(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const raw = String(formData.get("email") ?? "");
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success) {
    const { t } = await getT();
    return { fields: { email: t.x(parsed.error.issues[0].message) }, values: { email: raw } };
  }
  const email = parsed.data;

  const { ip } = await requestMeta();
  const { t } = await getT();
  const byIp = await hitRateLimit(`lookup:ip:${ip}`, 20, 15 * 60);
  if (!byIp.allowed) {
    return { error: t("auth.tooManyDevice", { wait: waitText(byIp.retryAfterSec, t) }), tone: "warning", values: { email } };
  }

  // البريد غير مسجّل (أو معطّل): اعتذار صريح بلا إرسال
  const user = await db.user.findUnique({ where: { email }, include: { client: true } });
  if (!user || !user.isActive || !user.client.isActive) {
    return { error: t("auth.emailNotFound"), tone: "warning", values: { email } };
  }

  // له جوال والخدمة مفعّلة: يختار القناة قبل أي إرسال
  if (user.mobile && smsReady(await getSmsSettings())) {
    await setPendingOtpEmail(email);
    redirect("/verify?choose=1");
  }

  // بريد فقط: الإرسال تلقائياً عبر البريد
  const result = await issueOtp(email, { reuseRecent: true });
  if (!result.ok) return result.state;

  await setPendingOtpEmail(email);
  redirect("/verify");
}

/** زر «عبر البريد» في شاشة اختيار القناة. */
async function sendEmailOtpActionImpl(_prev: ActionState): Promise<ActionState> {
  const email = await getPendingOtpEmail();
  if (!email) redirect("/login");
  const result = await issueOtp(email, { reuseRecent: true });
  if (!result.ok) return result.state;
  redirect("/verify");
}

/** زر "إعادة الإرسال" في شاشة الرمز. */
async function resendOtpActionImpl(_prev: ActionState): Promise<ActionState> {
  const email = await getPendingOtpEmail();
  if (!email) redirect("/login");

  const result = await issueOtp(email, { reuseRecent: false });
  if (!result.ok) return result.state;
  const { t } = await getT();
  return { ok: true, message: t("auth.resent") };
}

/** زر «أرسل الرمز عبر SMS»: بديل ثانٍ لمن لم يصله البريد، إلى الجوال المسجّل فقط. */
async function sendSmsOtpActionImpl(_prev: ActionState): Promise<ActionState> {
  const email = await getPendingOtpEmail();
  if (!email) redirect("/login");
  const result = await issueOtp(email, { reuseRecent: false, channel: "sms" });
  if (!result.ok) return result.state;
  redirect("/verify?via=sms"); // شاشة إدخال رمز الرسالة النصية
}

/** شاشة الرمز: يتحقق من الرمز وينشئ الجلسة. */
async function verifyOtpActionImpl(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = await getPendingOtpEmail();
  if (!email) redirect("/login");

  const { t } = await getT();
  const parsed = otpCodeSchema.safeParse(String(formData.get("code") ?? ""));
  if (!parsed.success) return { fields: { code: t.x(parsed.error.issues[0].message) } };
  const code = parsed.data;

  const meta = await requestMeta();
  const byIp = await hitRateLimit(`verify:ip:${meta.ip}`, 30, 15 * 60);
  if (!byIp.allowed) {
    return { error: t("auth.tooMany", { wait: waitText(byIp.retryAfterSec, t) }), tone: "warning" };
  }

  const otp = await db.otpCode.findFirst({
    where: { email, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!otp || otp.expiresAt <= new Date()) {
    return { error: t("auth.codeExpired"), tone: "warning" };
  }
  // حد ثانٍ لكل بريد، لا يتأثر بتغيير عنوان IP
  const byEmail = await hitRateLimit(`verify:email:${email}`, 15, 15 * 60);
  if (!byEmail.allowed) {
    return { error: t("auth.tooMany", { wait: waitText(byEmail.retryAfterSec, t) }), tone: "warning" };
  }

  // المحاولة تُحجز قبل المقارنة، فلا تتجاوز الطلبات المتزامنة حد المحاولات
  const left = await reserveOtpAttempt(otp.id, otp.attempts);
  if (left === null) {
    await db.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
    return { error: t("auth.attemptsExhausted"), tone: "warning" };
  }

  if (!otpMatches(otp.codeHash, email, code)) {
    if (left <= 0) {
      await db.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
      return { error: t("auth.wrongNoAttempts"), tone: "error" };
    }
    return { error: t("auth.wrongCode", { n: left }), tone: "error" };
  }

  // استهلاك الرمز مرة واحدة فقط حتى لو وصل طلبان في نفس اللحظة
  const consumed = await db.otpCode.updateMany({
    where: { id: otp.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (consumed.count !== 1) {
    return { error: t("auth.codeExpired"), tone: "warning" };
  }

  // قد يكون الأدمن عطّل البريد أو العميل بعد إرسال الرمز
  const user = await db.user.findUnique({ where: { email }, include: { client: true } });
  if (!user || !user.isActive || !user.client.isActive) {
    await clearPendingOtpEmail();
    return { error: t("auth.notRegistered"), tone: "warning" };
  }

  await createUserSession(user.id, meta);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  // كل دخول يبدأ من جديد: الطلبات غير المكتملة من زيارة سابقة تُحذف
  await purgeAbandonedDrafts(user.id);
  await clearPendingOtpEmail();
  redirect("/start");
}

async function logoutUserActionImpl() {
  const s = await getUserSession();
  // وضع النيابة (مشرف يتصفح صفحات العميل): الخروج يعيد المشرف إلى لوحة الإدارة
  if (s?.behalf) {
    await purgeBehalfDrafts(s.behalf.adminId, s.client.id);
    await clearUserCookie();
    redirect("/admin/upload");
  }
  if (s?.userId) await purgeAbandonedDrafts(s.userId);
  await destroySession("USER");
  redirect("/login");
}

// ── سجل التشغيل: كل إجراء يُنفَّذ عبر runLogged فيُسجَّل ما حدث (نجاح، رفض، تحويل، خطأ) دون تغيير سلوكه ──
export async function requestOtpAction(...args: Parameters<typeof requestOtpActionImpl>): Promise<Awaited<ReturnType<typeof requestOtpActionImpl>>> {
  return runLogged("auth.requestOtp", args, () => requestOtpActionImpl(...args));
}
export async function sendEmailOtpAction(...args: Parameters<typeof sendEmailOtpActionImpl>): Promise<Awaited<ReturnType<typeof sendEmailOtpActionImpl>>> {
  return runLogged("auth.sendEmailOtp", args, () => sendEmailOtpActionImpl(...args));
}
export async function resendOtpAction(...args: Parameters<typeof resendOtpActionImpl>): Promise<Awaited<ReturnType<typeof resendOtpActionImpl>>> {
  return runLogged("auth.resendOtp", args, () => resendOtpActionImpl(...args));
}
export async function sendSmsOtpAction(...args: Parameters<typeof sendSmsOtpActionImpl>): Promise<Awaited<ReturnType<typeof sendSmsOtpActionImpl>>> {
  return runLogged("auth.sendSmsOtp", args, () => sendSmsOtpActionImpl(...args));
}
export async function verifyOtpAction(...args: Parameters<typeof verifyOtpActionImpl>): Promise<Awaited<ReturnType<typeof verifyOtpActionImpl>>> {
  return runLogged("auth.verifyOtp", args, () => verifyOtpActionImpl(...args));
}
export async function logoutUserAction(...args: Parameters<typeof logoutUserActionImpl>): Promise<Awaited<ReturnType<typeof logoutUserActionImpl>>> {
  return runLogged("auth.logoutUser", args, () => logoutUserActionImpl(...args));
}
