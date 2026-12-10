"use client";

import { useActionState, useState } from "react";
import { useT } from "@/i18n/client";
import { adminManualRequestAction, adminUploadRequestsFileAction } from "@/actions/admin-request-uploads";
import { initialState } from "@/lib/action-state";
import { IMPORT_MAX_VARIABLES, MAX_REQUEST_FILE_BYTES } from "@/lib/request-import";
import { SENDER_TYPES } from "@/lib/sender-types";
import { VARIABLE_TYPES } from "@/lib/template-rules";
import { Alert, Field, SubmitButton, inputClass } from "@/components/ui";
import { buttonClass } from "@/components/button-styles";

const textareaClass = "w-full rounded-xl border border-field bg-white px-3.5 py-2.5 text-sm leading-6";

/**
 * رفع الطلبات نيابةً عن العميل: رأس مشترك (العميل، بريد الإشعارات، إرسال الإشعار، اللغة)
 * ثم إحدى الطريقتين: ملف إكسل أو إدخال يدوي لطلب واحد. كلاهما ينتهي بصفحة المعاينة نفسها.
 */
export function AdminUploadForms({ clients }: { clients: { id: string; name: string }[] }) {
  const t = useT();
  const [mode, setMode] = useState<"excel" | "manual">("excel");
  const [excelState, excelAction] = useActionState(adminUploadRequestsFileAction, initialState);
  const [manualState, manualAction] = useActionState(adminManualRequestAction, initialState);
  const [clientId, setClientId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [varCount, setVarCount] = useState(2);
  const state = mode === "excel" ? excelState : manualState;
  const error = (mode === "excel" ? localError : null) ?? state.error;

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setLocalError(null);
    if (f && !/\.xlsx$/i.test(f.name)) setLocalError(t("ci.local.xlsxOnly"));
    else if (f && f.size > MAX_REQUEST_FILE_BYTES) setLocalError(t("upload.tooBig", { mb: 2 }));
    setFile(f);
  }

  const tab = (k: "excel" | "manual", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === k}
      onClick={() => setMode(k)}
      className={`rounded-xl border px-4 py-2 text-small font-semibold ${mode === k ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white text-ink-2"}`}
    >
      {label}
    </button>
  );

  return (
    <form action={mode === "excel" ? excelAction : manualAction} className="flex flex-col gap-6">
      {error ? <Alert>{error}</Alert> : null}

      <section className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-6">
        <h2 className="text-lg font-bold">{t("au.headTitle")}</h2>
        <div className="grid gap-5 md:grid-cols-2">
          <Field id="au-client" label={t("col.client")}>
            <select id="au-client" name="clientId" required value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputClass(false)}>
              <option value="">{t("au.chooseClient")}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="au-email" label={t("au.notifyEmail")} hint={t("au.notifyEmailHint")}>
            <input id="au-email" name="notifyEmail" type="email" dir="ltr" required maxLength={254} placeholder="name@company.com" className={inputClass(false)} />
          </Field>
          <Field id="au-locale" label={t("au.locale")}>
            <select id="au-locale" name="locale" defaultValue="ar" className={inputClass(false)}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </Field>
          <label className="flex items-center gap-3 self-end rounded-xl border border-line px-3.5 py-3 text-small">
            <input type="checkbox" name="sendEmail" defaultChecked className="size-4" />
            <span>{t("au.sendEmail")}</span>
          </label>
        </div>
      </section>

      <div role="tablist" className="flex gap-2">
        {tab("excel", t("au.modeExcel"))}
        {tab("manual", t("au.modeManual"))}
      </div>

      {mode === "excel" ? (
        <section className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{t("au.excelHint")}</p>
            {clientId ? (
              <a href={`/admin/upload/template.xlsx?clientId=${clientId}`} className={buttonClass("secondary", "sm")}>
                {t("ri.downloadTemplate")}
              </a>
            ) : null}
          </div>
          <label
            htmlFor="au-file"
            className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-field bg-canvas-2 px-6 py-10 text-center hover:border-brand-600"
          >
            {file ? (
              <span dir="ltr" className="break-all font-mono text-sm">
                {file.name}
              </span>
            ) : (
              <span className="text-base font-semibold">{t("ri.chooseFile")}</span>
            )}
            <span className="text-[13px] text-muted">{t("ri.fileLimits")}</span>
            <input id="au-file" name="file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} className="sr-only" />
          </label>
          <div>
            <SubmitButton pendingText={t("ri.uploading")} disabled={!file || !!localError}>
              {t("ri.uploadFile")}
            </SubmitButton>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-6">
          <p className="text-sm text-muted">{t("au.manualHint")}</p>
          <div className="grid gap-5 md:grid-cols-2">
            <Field id="au-sender" label={t("col.senderName")} hint={t("au.senderHint")}>
              <input id="au-sender" name="senderName" type="text" dir="ltr" required maxLength={40} className={inputClass(false)} />
            </Field>
            <Field id="au-type" label={t("col.senderType")}>
              <select id="au-type" name="senderType" defaultValue="Service" className={inputClass(false)}>
                {SENDER_TYPES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="au-awareness" label={<>Client Name (Awareness) <span className="font-normal text-muted">{t("common.optional")}</span></>}>
              <input id="au-awareness" name="awarenessClientName" type="text" maxLength={255} className={inputClass(false)} />
            </Field>
            <Field id="au-tname" label={t("template.name")}>
              <input id="au-tname" name="templateName" type="text" dir="auto" required maxLength={100} className={inputClass(false)} />
            </Field>
          </div>
          <Field id="au-tdesc" label={t("template.description")}>
            <textarea id="au-tdesc" name="templateDescription" dir="auto" rows={2} required maxLength={1000} className={textareaClass} />
          </Field>
          <Field id="au-message" label={t("content.title")} hint={t("au.messageHint")}>
            <textarea id="au-message" name="message" dir="auto" rows={5} required maxLength={1000} className={textareaClass} />
          </Field>

          <div className="flex flex-col gap-3">
            <h3 className="text-small font-semibold">{t("content.varsTitle")}</h3>
            {Array.from({ length: varCount }, (_, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[1fr_180px_120px]">
                <input name={`var${i + 1}Name`} type="text" dir="auto" maxLength={100} aria-label={t("au.varName", { n: i + 1 })} placeholder={t("au.varName", { n: i + 1 })} className={inputClass(false)} />
                <select name={`var${i + 1}Type`} defaultValue="" aria-label={t("au.varType", { n: i + 1 })} className={inputClass(false)}>
                  <option value="">{t("au.varType", { n: i + 1 })}</option>
                  {VARIABLE_TYPES.map((v) => (
                    <option key={v.value} value={v.value}>
                      {t(v.key)}
                    </option>
                  ))}
                </select>
                <input name={`var${i + 1}Length`} type="number" min={1} dir="ltr" aria-label={t("au.varLength", { n: i + 1 })} placeholder={t("au.varLength", { n: i + 1 })} className={inputClass(false)} />
              </div>
            ))}
            {varCount < IMPORT_MAX_VARIABLES ? (
              <div>
                <button type="button" className={buttonClass("secondary", "sm")} onClick={() => setVarCount((n) => n + 1)}>
                  {t("au.addVar")}
                </button>
              </div>
            ) : null}
          </div>
          <div>
            <SubmitButton pendingText={t("common.working")}>{t("au.checkManual")}</SubmitButton>
          </div>
        </section>
      )}
    </form>
  );
}
