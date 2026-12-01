"use client";

import { useActionState } from "react";
import { saveAiSettingsAction, testAiAction } from "@/actions/ai-settings";
import { initialState } from "@/lib/action-state";
import { Alert, Field, SubmitButton, inputClass } from "@/components/ui";
import { useT } from "@/i18n/client";

type S = {
  enabled: boolean;
  model: string;
  mode: string;
  scope: string;
  monthlyBudgetUsd: number;
  priceInPerM: number;
  priceOutPerM: number;
  usdToSar: number;
  workspaceId: string;
  tokenMasked: string | null;
  tokenBroken: boolean;
};

export function AiSettingsForm({ s }: { s: S }) {
  const t = useT();
  const [state, action] = useActionState(saveAiSettingsAction, initialState);
  const [test, testAction] = useActionState(testAiAction, initialState);
  const f = state.fields;
  return (
    <div className="flex flex-col gap-5">
      <form action={action} className="flex flex-col gap-5" noValidate>
        {state.error ? <Alert>{state.error}</Alert> : null}
        {state.ok ? <Alert tone="success">{state.message}</Alert> : null}

        <label className="flex min-h-11 items-center gap-3 text-small font-semibold">
          <input type="checkbox" name="enabled" value="1" defaultChecked={s.enabled} className="size-5" />
          {t("ai.f.enabled")}
        </label>

        <Field id="token" label={t("ai.f.token")} error={f?.token} hint={s.tokenBroken ? t("ai.f.tokenBroken") : s.tokenMasked ? t("ai.f.tokenSaved", { mask: s.tokenMasked }) : t("ai.f.tokenHint")}>
          <input id="token" name="token" type="password" dir="ltr" autoComplete="off" placeholder="sk-ant-…" className={`${inputClass(!!f?.token)} text-left font-mono`} />
        </Field>
        {s.tokenMasked || s.tokenBroken ? (
          <label className="flex items-center gap-2 text-meta text-muted">
            <input type="checkbox" name="clearToken" value="1" className="size-4" />
            {t("ai.f.clearToken")}
          </label>
        ) : null}

        <Field id="workspaceId" label={t("ai.f.workspace")} error={f?.workspaceId} hint={t("ai.f.workspaceHint")}>
          <input id="workspaceId" name="workspaceId" type="text" dir="ltr" autoComplete="off" defaultValue={s.workspaceId} placeholder="wrkspc_…" className={`${inputClass(!!f?.workspaceId)} text-left font-mono`} />
        </Field>

        <div className="grid gap-5 md:grid-cols-3">
          <Field id="model" label={t("ai.f.model")} error={f?.model} hint={t("ai.f.modelHint")}>
            <input id="model" name="model" type="text" dir="ltr" defaultValue={s.model} list="ai-models" className={`${inputClass(!!f?.model)} text-left font-mono`} />
            <datalist id="ai-models">
              <option value="claude-haiku-5-5" />
              <option value="claude-sonnet-5-5" />
            </datalist>
          </Field>
          <Field id="mode" label={t("ai.f.mode")} error={f?.mode} hint={t("ai.f.modeHint")}>
            <select id="mode" name="mode" defaultValue={s.mode} className={inputClass(!!f?.mode)}>
              <option value="advisory">{t("ai.mode.advisory")}</option>
              <option value="blocking">{t("ai.mode.blocking")}</option>
            </select>
          </Field>
          <Field id="scope" label={t("ai.f.scope")} error={f?.scope} hint={t("ai.f.scopeHint")}>
            <select id="scope" name="scope" defaultValue={s.scope} className={inputClass(!!f?.scope)}>
              <option value="sensitive">{t("ai.scope.sensitive")}</option>
              <option value="all">{t("ai.scope.all")}</option>
            </select>
          </Field>
        </div>

        <div className="grid gap-5 md:grid-cols-4">
          <Field id="monthlyBudgetUsd" label={t("ai.f.budget")} error={f?.monthlyBudgetUsd} hint={t("ai.f.budgetHint")}>
            <input id="monthlyBudgetUsd" name="monthlyBudgetUsd" type="number" step="0.01" min="0" dir="ltr" defaultValue={s.monthlyBudgetUsd} className={`${inputClass(!!f?.monthlyBudgetUsd)} text-left`} />
          </Field>
          <Field id="priceInPerM" label={t("ai.f.priceIn")} error={f?.priceInPerM}>
            <input id="priceInPerM" name="priceInPerM" type="number" step="0.01" min="0" dir="ltr" defaultValue={s.priceInPerM} className={`${inputClass(!!f?.priceInPerM)} text-left`} />
          </Field>
          <Field id="priceOutPerM" label={t("ai.f.priceOut")} error={f?.priceOutPerM}>
            <input id="priceOutPerM" name="priceOutPerM" type="number" step="0.01" min="0" dir="ltr" defaultValue={s.priceOutPerM} className={`${inputClass(!!f?.priceOutPerM)} text-left`} />
          </Field>
          <Field id="usdToSar" label={t("ai.f.sar")} error={f?.usdToSar}>
            <input id="usdToSar" name="usdToSar" type="number" step="0.01" min="0" dir="ltr" defaultValue={s.usdToSar} className={`${inputClass(!!f?.usdToSar)} text-left`} />
          </Field>
        </div>
        <p className="text-meta text-muted">{t("ai.f.priceNote")}</p>

        <div>
          <SubmitButton pendingText={t("common.saving")}>{t("ai.save")}</SubmitButton>
        </div>
      </form>

      <form action={testAction} className="flex flex-col gap-3 border-t border-hair pt-5">
        {test.error ? <Alert>{test.error}</Alert> : null}
        {test.ok ? <Alert tone="success">{test.message}</Alert> : null}
        <div>
          <SubmitButton variant="outline" pendingText={t("common.working")}>
            {t("ai.test.btn")}
          </SubmitButton>
        </div>
        <p className="text-meta text-muted">{t("ai.test.note")}</p>
      </form>
    </div>
  );
}
