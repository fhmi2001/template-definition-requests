"use client";

import { useActionState, useState } from "react";
import { useT } from "@/i18n/client";
import { applyRequestImportAction, cancelRequestImportAction, saveAwarenessNamesAction, uploadImportPledgeAction } from "@/actions/request-imports";
import { initialState } from "@/lib/action-state";
import { Alert, ConfirmButton, SubmitButton } from "@/components/ui";

/** رفع خطاب التعهد الواحد للدفعة. */
export function PledgeUpload({ importId, uploadedName }: { importId: string; uploadedName: string | null }) {
  const [state, action] = useActionState(uploadImportPledgeAction.bind(null, importId), initialState);
  const [file, setFile] = useState<File | null>(null);
  const t = useT();
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}
      {uploadedName ? (
        <p className="text-meta text-ink-2">
          {t("ri.pledgeUploaded")}: <span dir="ltr" className="font-mono">{uploadedName}</span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <input name="pledge" type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
        <SubmitButton variant="secondary" disabled={!file}>
          {uploadedName ? t("ri.pledgeReplace") : t("ri.pledgeUpload")}
        </SubmitButton>
      </div>
    </form>
  );
}

export function ImportDecision({ importId, count, canApply }: { importId: string; count: number; canApply: boolean }) {
  const [state, action] = useActionState(applyRequestImportAction.bind(null, importId), initialState);
  const t = useT();
  return (
    <div className="flex flex-col gap-3">
      {state.error ? <Alert>{state.error}</Alert> : null}
      <div className="flex flex-wrap items-center gap-2">
        {canApply ? (
          <form action={action}>
            <ConfirmButton variant="primary" pendingText={t("ri.submitting")} message={t("ri.confirmSubmit", { n: count })}>
              {t("ri.submitN", { n: count })}
            </ConfirmButton>
          </form>
        ) : null}
        <form action={cancelRequestImportAction.bind(null, importId)}>
          <ConfirmButton message={t("ri.cancelConfirm")}>{t("common.cancel")}</ConfirmButton>
        </form>
      </div>
    </div>
  );
}

/** اسم الجهة (Client Name) لكل قالب من نوع Awareness: شرط لقبول القالب. */
export function AwarenessNames({ importId, rows }: { importId: string; rows: { row: number; sender: string; template: string }[] }) {
  const [state, action] = useActionState(saveAwarenessNamesAction.bind(null, importId), initialState);
  const t = useT();
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.row} className="flex flex-wrap items-center gap-3">
            <span className="min-w-[220px] text-small">
              <span className="tabular-nums text-muted">#{r.row}</span> · <bdi dir="ltr" className="font-mono">{r.sender}</bdi> · <bdi>{r.template}</bdi>
            </span>
            <input
              name={`name_${r.row}`}
              maxLength={255}
              dir="auto"
              aria-label={t("ri.nameLabel", { row: r.row })}
              placeholder={t("ri.namePlaceholder")}
              className="min-w-[240px] flex-1 rounded-xl border border-field bg-white px-3 py-2 text-body"
            />
          </li>
        ))}
      </ul>
      <div>
        <SubmitButton variant="secondary" pendingText={t("ri.checking")}>
          {t("ri.nameSave")}
        </SubmitButton>
      </div>
    </form>
  );
}
