"use client";

import { useActionState, useState } from "react";
import { useT } from "@/i18n/client";
import { uploadRequestsFileAction } from "@/actions/request-imports";
import { initialState } from "@/lib/action-state";
import { MAX_REQUEST_FILE_BYTES } from "@/lib/request-import";
import { Alert, SubmitButton } from "@/components/ui";

export function RequestsUploadForm() {
  const [state, action] = useActionState(uploadRequestsFileAction, initialState);
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const t = useT();

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setLocalError(null);
    if (f && !/\.xlsx$/i.test(f.name)) setLocalError(t("ci.local.xlsxOnly"));
    else if (f && f.size > MAX_REQUEST_FILE_BYTES) setLocalError(t("upload.tooBig", { mb: 2 }));
    setFile(f);
  }
  const error = localError ?? state.error;

  return (
    <form action={action} className="flex flex-col gap-4">
      {error ? <Alert>{error}</Alert> : null}
      <label
        htmlFor="requests-file"
        className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-field bg-canvas-2 px-6 py-10 text-center hover:border-brand-600 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-brand-600 focus-within:outline-solid"
      >
        {file ? (
          <span dir="ltr" className="break-all font-mono text-sm">
            {file.name}
          </span>
        ) : (
          <span className="text-base font-semibold">{t("ri.chooseFile")}</span>
        )}
        <span className="text-[13px] text-muted">{t("ri.fileLimits")}</span>
        <input id="requests-file" name="file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onChange} className="sr-only" />
      </label>
      <div>
        <SubmitButton pendingText={t("ri.checking")} disabled={!file || !!localError}>
          {t("ri.uploadCheck")}
        </SubmitButton>
      </div>
    </form>
  );
}
