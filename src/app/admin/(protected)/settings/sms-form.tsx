"use client";

import { useActionState } from "react";
import { saveSmsSettingsAction, testSmsAction } from "@/actions/sms-settings";
import { initialState } from "@/lib/action-state";
import { Alert, Field, SubmitButton, inputClass } from "@/components/ui";
import { useT } from "@/i18n/client";

type S = { enabled: boolean; senderName: string; tokenMasked: string | null; tokenBroken: boolean };

export function SmsSettingsForm({ s }: { s: S }) {
  const t = useT();
  const [state, action] = useActionState(saveSmsSettingsAction, initialState);
  const [test, testAction] = useActionState(testSmsAction, initialState);
  const f = state.fields;
  return (
    <div className="flex flex-col gap-5">
      <form action={action} className="flex flex-col gap-5" noValidate>
        {state.error ? <Alert>{state.error}</Alert> : null}
        {state.ok ? <Alert tone="success">{state.message}</Alert> : null}

        <label className="flex min-h-11 items-center gap-3 text-small font-semibold">
          <input type="checkbox" name="enabled" value="1" defaultChecked={s.enabled} className="size-5" />
          {t("sms.f.enabled")}
        </label>

        <Field id="sms-token" label={t("sms.f.token")} error={f?.token} hint={s.tokenBroken ? t("ai.f.tokenBroken") : s.tokenMasked ? t("ai.f.tokenSaved", { mask: s.tokenMasked }) : t("sms.f.tokenHint")}>
          <input id="sms-token" name="token" type="password" dir="ltr" autoComplete="off" className={`${inputClass(!!f?.token)} text-left font-mono`} />
        </Field>
        {s.tokenMasked || s.tokenBroken ? (
          <label className="flex items-center gap-2 text-meta text-muted">
            <input type="checkbox" name="clearToken" value="1" className="size-4" />
            {t("ai.f.clearToken")}
          </label>
        ) : null}

        <Field id="sms-sender" label={t("sms.f.sender")} error={f?.senderName} hint={t("sms.f.senderHint")}>
          <input id="sms-sender" name="senderName" type="text" dir="ltr" maxLength={11} defaultValue={s.senderName} className={`${inputClass(!!f?.senderName)} max-w-60 text-left font-mono`} />
        </Field>

        <div>
          <SubmitButton pendingText={t("common.saving")}>{t("sms.save")}</SubmitButton>
        </div>
      </form>

      <form action={testAction} className="flex flex-col gap-3 border-t border-hair pt-5" noValidate>
        {test.error ? <Alert>{test.error}</Alert> : null}
        {test.ok ? <Alert tone="success">{test.message}</Alert> : null}
        <Field id="sms-test" label={t("sms.test.label")} hint={t("sms.test.note")}>
          <input id="sms-test" name="mobile" type="text" dir="ltr" inputMode="numeric" placeholder="9665XXXXXXXX" className={`${inputClass(false)} max-w-60 text-left font-mono`} />
        </Field>
        <div>
          <SubmitButton variant="outline" pendingText={t("common.working")}>
            {t("sms.test.btn")}
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
