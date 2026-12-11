"use client";

import { useActionState, useEffect, useState } from "react";
import { resendOtpAction, sendEmailOtpAction, sendSmsOtpAction, verifyOtpAction } from "@/actions/user-auth";
import { initialState, type ActionState } from "@/lib/action-state";
import { Alert, Field, SubmitButton, inputClass } from "@/components/ui";
import { useT } from "@/i18n/client";

function secondsUntil(iso: string | null, now: number) {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000));
}

type VerifyAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;
type ResendAction = (prev: ActionState) => Promise<ActionState>;

/** شاشة الرمز. تُستخدم للعميل، وللأدمن بتمرير actions الخاصة به. */
export function VerifyForm({
  expiresAt,
  resendAvailableAt,
  verifyAction = verifyOtpAction,
  resendAction = resendOtpAction,
  smsAvailable = false,
  via = "email",
}: {
  expiresAt: string | null;
  resendAvailableAt: string | null;
  verifyAction?: VerifyAction;
  resendAction?: ResendAction;
  /** خيار SMS متاح لهذا المستخدم (له جوال محفوظ والخدمة مفعّلة): لا يُمرَّر الرقم للمتصفح هنا */
  smsAvailable?: boolean;
  /** القناة التي أُرسل عبرها الرمز الحالي */
  via?: "email" | "sms";
}) {
  const [state, verify] = useActionState(verifyAction, initialState);
  const [resendState, resend] = useActionState(resendAction, initialState);
  const [smsState, sendSms] = useActionState(sendSmsOtpAction, initialState);
  const [now, setNow] = useState(() => Date.now());
  const t = useT();
  const [code, setCode] = useState("");

  // آخر رسالة ظاهرة تخص آخر زر ضُغط (التحقق أو إعادة الإرسال)
  const [last, setLast] = useState<"verify" | "resend" | "sms" | null>(null);
  useEffect(() => {
    if (state !== initialState) {
      setLast("verify");
      setCode(""); // بعد رمز خاطئ يُفرَّغ الحقل لإعادة الإدخال
    }
  }, [state]);

  // بعد إعادة الإرسال تبدأ المهلتان من جديد
  const [timers, setTimers] = useState({ expiresAt, resendAvailableAt });
  useEffect(() => {
    if (resendState !== initialState) setLast("resend");
    if (resendState.ok || smsState.ok) {
      const t = Date.now();
      setTimers({
        expiresAt: new Date(t + 5 * 60 * 1000).toISOString(),
        resendAvailableAt: new Date(t + 60 * 1000).toISOString(),
      });
      setCode("");
    }
  }, [resendState, smsState]);

  useEffect(() => {
    if (smsState !== initialState) setLast("sms");
  }, [smsState]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const left = secondsUntil(timers.expiresAt, now);
  const cooldown = secondsUntil(timers.resendAvailableAt, now);
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="flex flex-col gap-6">
      {last === "verify" && state.error ? <Alert tone={state.tone ?? "error"}>{state.error}</Alert> : null}
      {last === "resend" && resendState.error ? <Alert tone={resendState.tone ?? "error"}>{resendState.error}</Alert> : null}
      {last === "resend" && resendState.message ? <Alert tone="success">{resendState.message}</Alert> : null}
      {last === "sms" && smsState.error ? <Alert tone={smsState.tone ?? "error"}>{smsState.error}</Alert> : null}
      {last === "sms" && smsState.message ? <Alert tone="success">{smsState.message}</Alert> : null}
      {left === 0 && !(last === "verify" && state.error) ? (
        <Alert tone="warning">{t("verify.expired")}</Alert>
      ) : null}

      <form action={verify} className="flex flex-col gap-6" noValidate>
        <Field
          id="code"
          label={
            <span className="flex w-full items-baseline justify-between gap-2">
              <span>{t("verify.codeLabel")}</span>
              <span className="text-meta font-normal text-muted">
                {t("verify.expiresIn")}{" "}
                <span dir="ltr" className="font-mono font-medium text-ink">
                  {mm}:{ss}
                </span>
              </span>
            </span>
          }
          error={state.fields?.code}
        >
          <input
            id="code"
            name="code"
            type="text"
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="••••••"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
            autoFocus
            aria-invalid={state.fields?.code ? true : undefined}
            className={`${inputClass(!!state.fields?.code)} h-16 text-center font-mono text-[32px] tracking-[0.5em]`}
          />
        </Field>
        <SubmitButton pendingText={t("verify.checking")} className="min-h-12 text-body">
          {t("verify.submit")}
        </SubmitButton>
      </form>

      {via === "sms" ? (
        // رمز الجوال: الإعادة عبر الجوال فقط
        <form action={sendSms} className="flex min-h-11 items-center justify-center gap-1.5 text-small text-muted">
          <span>{t("verify.notReceived")}</span>
          {cooldown > 0 ? (
            <span aria-live="off">{t("verify.resendIn", { n: cooldown })}</span>
          ) : (
            <SubmitButton variant="ghost" pendingText={t("login.sending")} className="min-h-11 px-2 text-small text-brand-600 underline">
              {t("verify.resend")}
            </SubmitButton>
          )}
        </form>
      ) : smsAvailable ? (
        // بعد انتهاء مهلة البريد: يظهر خيار الرسالة النصية فقط
        <form action={sendSms} className="flex flex-col items-center gap-1 text-small text-muted">
          {cooldown > 0 ? (
            <span aria-live="off">
              {t("verify.notReceived")} {t("verify.resendIn", { n: cooldown })}
            </span>
          ) : (
            <>
              <span>{t("verify.smsHint")}</span>
              <SubmitButton variant="ghost" pendingText={t("login.sending")} className="min-h-11 px-2 text-small text-brand-600 underline">
                {t("verify.smsBtn")}
              </SubmitButton>
            </>
          )}
        </form>
      ) : (
        <form action={resend} className="flex min-h-11 items-center justify-center gap-1.5 text-small text-muted">
          <span>{t("verify.notReceived")}</span>
          {cooldown > 0 ? (
            <span aria-live="off">{t("verify.resendIn", { n: cooldown })}</span>
          ) : (
            <SubmitButton variant="ghost" pendingText={t("login.sending")} className="min-h-11 px-2 text-small text-brand-600 underline">
              {t("verify.resend")}
            </SubmitButton>
          )}
        </form>
      )}
    </div>
  );
}

/** اختيار قناة الرمز (بريد أو SMS) قبل أي إرسال، لمن له جوال مسجّل. */
export function ChannelChoice({ maskedEmail, maskedMobile }: { maskedEmail: string; maskedMobile: string }) {
  const [emailState, sendEmail] = useActionState(sendEmailOtpAction, initialState);
  const [smsState, sendSms] = useActionState(sendSmsOtpAction, initialState);
  const t = useT();
  const err = emailState.error ? emailState : smsState.error ? smsState : null;

  return (
    <div className="flex flex-col gap-4">
      {err ? <Alert tone={err.tone ?? "error"}>{err.error}</Alert> : null}
      <form action={sendEmail}>
        <SubmitButton pendingText={t("login.sending")} className="min-h-12 w-full text-body">
          {t("verify.viaEmail")} · <span dir="ltr">{maskedEmail}</span>
        </SubmitButton>
      </form>
      <form action={sendSms}>
        <SubmitButton pendingText={t("login.sending")} className="min-h-12 w-full text-body">
          {t("verify.viaSms")} · <span dir="ltr">{maskedMobile}</span>
        </SubmitButton>
      </form>
    </div>
  );
}
