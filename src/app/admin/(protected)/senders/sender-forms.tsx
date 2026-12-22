"use client";

import { useActionState, useEffect, useRef } from "react";
import { createSenderAction, revertSenderFieldAction, updateSenderAction, updateSenderDataAction } from "@/actions/senders";
import { SENDER_DATA_FIELDS, type SenderDataKey, type SenderDataValues } from "@/lib/sender-fields";
import { initialState } from "@/lib/action-state";
import { SENDER_NAME_RULE } from "@/lib/validation";
import { Alert, Field, SubmitButton, inputClass } from "@/components/ui";
import { useT } from "@/i18n/client";

/** إضافة مرسل يدوياً. */
export function CreateSenderForm() {
  const [state, action] = useActionState(createSenderAction, initialState);
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-5" noValidate>
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Field id="new-sender" label={t("col.senderName")} error={state.fields?.name} hint={t.x(SENDER_NAME_RULE)}>
          <input
            id="new-sender"
            name="name"
            type="text"
            dir="ltr"
            maxLength={11}
            placeholder="SenderName"
            autoComplete="off"
            defaultValue={state.ok ? "" : (state.values?.name ?? "")}
            className={`${inputClass(!!state.fields?.name)} font-mono`}
          />
        </Field>
        <Field id="new-sender-desc" label={<>{t("senders.description")} <span className="font-normal text-muted">{t("common.optional")}</span></>} error={state.fields?.description}>
          <input
            id="new-sender-desc"
            name="description"
            type="text"
            placeholder={t("senders.descPlaceholder")}
            defaultValue={state.ok ? "" : (state.values?.description ?? "")}
            className={inputClass(!!state.fields?.description)}
          />
        </Field>
      </div>
      <div>
        <SubmitButton pendingText={t("common.saving")}>{t("senders.addSubmit")}</SubmitButton>
      </div>
    </form>
  );
}

/** تعديل اسم المرسل ووصفه. */
export function EditSenderForm({
  senderId,
  name,
  description,
  linkedToExcel,
}: {
  senderId: string;
  name: string;
  description: string | null;
  linkedToExcel: boolean;
}) {
  const [state, action] = useActionState(updateSenderAction.bind(null, senderId), initialState);
  const t = useT();

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Field
          id="edit-sender"
          label={t("col.senderName")}
          error={state.fields?.name}
          hint={linkedToExcel ? t("senders.excelCaseOnly") : t.x(SENDER_NAME_RULE)}
        >
          <input
            id="edit-sender"
            name="name"
            type="text"
            dir="ltr"
            maxLength={11}
            autoComplete="off"
            defaultValue={state.values?.name ?? name}
            className={`${inputClass(!!state.fields?.name)} font-mono`}
          />
        </Field>
        <Field id="edit-sender-desc" label={<>{t("senders.description")} <span className="font-normal text-muted">{t("common.optional")}</span></>} error={state.fields?.description}>
          <input
            id="edit-sender-desc"
            name="description"
            type="text"
            defaultValue={state.values?.description ?? description ?? ""}
            className={inputClass(!!state.fields?.description)}
          />
        </Field>
      </div>
      <div>
        <SubmitButton pendingText={t("common.saving")}>{t("clients.saveChanges")}</SubmitButton>
      </div>
    </form>
  );
}

/** وسم الحقل المعدّل يدوياً (لا يغيّره رفع ملف إكسل جديد). */
export function ManualBadge({ label }: { label: string }) {
  return <span className="rounded-md bg-warn-50 px-2 py-0.5 text-meta font-semibold text-warn-700">{label}</span>;
}

/** تعديل بيانات المرسل القادمة من الإكسل. الحقل المعدّل يبقى كما هو عند رفع ملف جديد. */
export function EditSenderDataForm({
  senderId,
  initial,
  manual,
  customerTypes,
  senderTypes,
}: {
  senderId: string;
  initial: SenderDataValues;
  manual: SenderDataKey[];
  customerTypes: { value: string; label: string }[];
  senderTypes: { value: string; label: string }[];
}) {
  const [state, action] = useActionState(updateSenderDataAction.bind(null, senderId), initialState);
  const t = useT();
  const isManual = new Set(manual);
  const value = (k: Exclude<SenderDataKey, "senderTypes">) => state.values?.[k] ?? initial[k];
  const pickedTypes = state.values ? (state.values.senderTypes ?? "").split(",").filter(Boolean) : initial.senderTypes;

  const label = (k: SenderDataKey, text: string) => (
    <span className="flex flex-wrap items-center gap-2">
      {text}
      {isManual.has(k) ? <ManualBadge label={t("senderData.manual")} /> : null}
    </span>
  );
  const revert = (k: SenderDataKey) =>
    isManual.has(k) ? (
      <button
        type="submit"
        formAction={revertSenderFieldAction.bind(null, senderId, k)}
        formNoValidate
        className="min-h-6 self-start text-meta font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800"
      >
        {t("senderData.revert")}
      </button>
    ) : null;

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {SENDER_DATA_FIELDS.map((f) => {
          const id = `sd-${f.key}`;
          if (f.kind === "types") {
            return (
              <fieldset key={f.key} className="flex min-w-0 flex-col gap-2 md:col-span-2">
                <legend className="mb-2 text-sm font-semibold">{label(f.key, t(f.label))}</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {senderTypes.map((o) => (
                    <label key={o.value} className="flex min-h-6 items-center gap-2 text-sm">
                      <input type="checkbox" name={f.key} value={o.value} defaultChecked={pickedTypes.includes(o.value)} className="size-4" />
                      {o.label}
                    </label>
                  ))}
                </div>
                {revert(f.key)}
              </fieldset>
            );
          }
          const err = state.fields?.[f.key];
          return (
            <div key={f.key} className="flex min-w-0 flex-col gap-1.5">
              <Field id={id} label={label(f.key, t(f.label))} error={err}>
                {f.kind === "customerType" ? (
                  <select id={id} name={f.key} defaultValue={value(f.key)} className={inputClass(!!err)}>
                    <option value="">—</option>
                    {customerTypes.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    name={f.key}
                    type={f.kind === "date" ? "date" : f.kind === "email" ? "email" : "text"}
                    dir={"ltr" in f && f.ltr ? "ltr" : undefined}
                    maxLength={f.max || undefined}
                    autoComplete="off"
                    defaultValue={value(f.key)}
                    className={inputClass(!!err)}
                  />
                )}
              </Field>
              {revert(f.key)}
            </div>
          );
        })}
      </div>
      <p className="text-meta leading-6 text-muted">{t("senderData.note")}</p>
      <div>
        <SubmitButton pendingText={t("common.saving")}>{t("clients.saveChanges")}</SubmitButton>
      </div>
    </form>
  );
}
