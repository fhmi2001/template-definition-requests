"use client";

import { useActionState, useEffect } from "react";
import Script from "next/script";
import { requestOtpAction } from "@/actions/user-auth";
import { initialState } from "@/lib/action-state";
import { Alert, Field, SubmitButton, inputClass } from "@/components/ui";
import { useT } from "@/i18n/client";

declare global {
  interface Window {
    turnstile?: { reset: () => void };
  }
}

export function LoginForm({ turnstileSiteKey = null }: { turnstileSiteKey?: string | null }) {
  const [state, action] = useActionState(requestOtpAction, initialState);
  const t = useT();

  // الرمز يُستعمل مرة واحدة: بعد كل محاولة نطلب تحدياً جديداً
  useEffect(() => {
    if (state !== initialState) window.turnstile?.reset();
  }, [state]);

  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      {state.error ? <Alert tone={state.tone ?? "error"}>{state.error}</Alert> : null}

      <Field id="email" label={t("login.email")} error={state.fields?.email}>
        <input
          id="email"
          name="email"
          type="email"
          dir="ltr"
          autoComplete="email"
          inputMode="email"
          placeholder="name@company.com"
          defaultValue={state.values?.email ?? ""}
          required
          aria-invalid={state.fields?.email ? true : undefined}
          aria-describedby={state.fields?.email ? "email-error" : undefined}
          className={`${inputClass(!!state.fields?.email)} text-left`}
        />
      </Field>

      {turnstileSiteKey ? (
        <>
          <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" async defer />
          <div className="cf-turnstile" data-sitekey={turnstileSiteKey} data-language="auto" />
        </>
      ) : null}

      <div className="flex flex-col gap-3.5">
        <SubmitButton pendingText={t("login.sending")} className="h-12 text-body">
          {t("login.send")}
        </SubmitButton>
        <p className="text-meta text-muted">{t("login.hint")}</p>
      </div>
    </form>
  );
}
