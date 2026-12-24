"use client";

import { useActionState, useState } from "react";
import { useT } from "@/i18n/client";
import { applyStcStatusAction, previewStcReportAction, type StcApplyState, type StcPreviewState } from "@/actions/stc-status";
import { Alert, SubmitButton } from "@/components/ui";
import { TableScroll } from "@/components/surfaces";
import type { Plan, PlanItem } from "@/server/stc-status";
import type { MessageKey } from "@/i18n/translate";

const th = "px-4 py-2.5 text-start font-semibold";
const td = "px-4 py-3 align-top";

/** رفع تقرير STC ثم معاينة واعتماد. لا يتغير شيء قبل زر الاعتماد. */
export function StcStatusForms() {
  const t = useT();
  const [preview, previewAction] = useActionState<StcPreviewState, FormData>(previewStcReportAction, {});
  const [applied, applyAction] = useActionState<StcApplyState, FormData>(applyStcStatusAction, {});
  const plan = preview.plan;

  return (
    <div className="flex flex-col gap-6">
      <form action={previewAction} className="flex flex-wrap items-end gap-4 rounded-2xl border border-line bg-surface p-5">
        <label className="flex min-w-64 flex-1 flex-col gap-1.5 text-meta font-semibold">
          {t("stc.file")}
          <input type="file" name="file" accept=".xlsx" required className="text-small" />
          <span className="font-normal text-muted">{t("stc.fileHint")}</span>
        </label>
        <SubmitButton pendingText={t("stc.reading")}>{t("stc.preview")}</SubmitButton>
      </form>

      {preview.error ? <Alert>{preview.error}</Alert> : null}
      {plan ? <PlanView key={preview.readAt} plan={plan} fileName={preview.fileName ?? ""} applied={applied} applyAction={applyAction} /> : null}
    </div>
  );
}

function PlanView({ plan, fileName, applied, applyAction }: { plan: Plan; fileName: string; applied: StcApplyState; applyAction: (f: FormData) => void }) {
  const t = useT();
  const [approve, setApprove] = useState<Set<string>>(() => new Set(plan.approve.map((p) => p.id)));
  const toggle = (id: string) =>
    setApprove((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // Reasons that came with the file (the script's «Rejection Reason» column)
  const filled = plan.reject.filter((p) => p.reason).length;
  const tiles: [MessageKey, number, string][] = [
    ["stc.tile.total", plan.total, "text-ink"],
    ["stc.tile.pending", plan.pending, "text-ink"],
    ["stc.tile.approve", plan.approve.length, "text-brand-700"],
    ["stc.tile.reject", plan.reject.length, "text-danger-700"],
    ["stc.tile.done", plan.done, "text-ink"],
    ["stc.tile.check", plan.conflicts.length + plan.notFound.length, plan.conflicts.length + plan.notFound.length ? "text-warn-700" : "text-ink"],
  ];
  const head = (cols: MessageKey[]) => (
    <thead className="bg-canvas-2 text-meta text-muted">
      <tr>
        {cols.map((c) => (
          <th key={c} scope="col" className={th}>
            {t(c)}
          </th>
        ))}
      </tr>
    </thead>
  );
  const itemCells = (p: PlanItem) => (
    <>
      <td className={`${td} font-mono text-meta`}>
        <a href={`/admin/requests/${p.id}`} target="_blank" rel="noreferrer" dir="ltr" className="text-brand-700 underline-offset-4 hover:underline">
          {p.ref}
        </a>
      </td>
      <td className={td} dir="auto">
        {p.client}
      </td>
      <td className={td} dir="auto">
        <div>{p.sender}</div>
        <div className="text-meta text-muted">{p.templateName}</div>
      </td>
      <td className={`${td} font-mono text-meta`}>
        <span dir="ltr">{p.stcId}</span>
      </td>
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <p className="text-meta text-muted">{t("stc.fileName", { name: fileName })}</p>
      <section className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([k, n, tone]) => (
          <div key={k} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-surface px-4 py-3">
            <span className="text-meta font-semibold text-subtle">{t(k)}</span>
            <span className={`text-[1.75rem] font-semibold leading-none tabular-nums ${tone}`}>{n}</span>
          </div>
        ))}
      </section>

      {applied.error ? <Alert>{applied.error}</Alert> : null}
      {applied.ok ? (
        <Alert tone="success">{applied.message}</Alert>
      ) : plan.approve.length + plan.reject.length > 0 ? (
        <form action={applyAction} className="flex flex-col gap-6">
          {plan.approve.length ? (
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-title font-semibold">{t("stc.approveTitle", { n: approve.size, total: plan.approve.length })}</h2>
                <button
                  type="button"
                  onClick={() => setApprove(approve.size === plan.approve.length ? new Set() : new Set(plan.approve.map((p) => p.id)))}
                  className="min-h-9 text-meta font-semibold text-brand-700 underline-offset-4 hover:underline"
                >
                  {t(approve.size === plan.approve.length ? "stc.selectNone" : "stc.selectAll")}
                </button>
              </div>
              <TableScroll>
                  <table className="w-full min-w-[760px] text-small">
                    <caption className="sr-only">{t("stc.approveTitle", { n: approve.size, total: plan.approve.length })}</caption>
                    {head(["stc.col.pick", "stc.col.ref", "col.client", "stc.col.template", "stc.col.stcId"])}
                    <tbody>
                      {plan.approve.map((p) => (
                        <tr key={p.id} className="border-t border-hair">
                          <td className={td}>
                            <input type="checkbox" name="approve" value={p.id} checked={approve.has(p.id)} onChange={() => toggle(p.id)} aria-label={p.ref} className="size-4" />
                          </td>
                          {itemCells(p)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
            </section>
          ) : null}

          {plan.reject.length ? (
            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t("stc.rejectTitle", { n: plan.reject.length })}</h2>
              <p className="text-small text-muted">{filled ? t("stc.rejectHintFilled", { n: filled, total: plan.reject.length }) : t("stc.rejectHint")}</p>
              <TableScroll>
                  <table className="w-full min-w-[900px] text-small">
                    <caption className="sr-only">{t("stc.rejectTitle", { n: plan.reject.length })}</caption>
                    {head(["stc.col.ref", "col.client", "stc.col.template", "stc.col.stcId", "stc.col.reason"])}
                    <tbody>
                      {plan.reject.map((p) => (
                        <tr key={p.id} className="border-t border-hair">
                          {itemCells(p)}
                          <td className={td}>
                            <textarea name={`reason:${p.id}`} rows={p.reason ? 5 : 2} defaultValue={p.reason} dir="auto" maxLength={1000} placeholder={t("stc.reasonPlaceholder")} aria-label={`${t("stc.col.reason")} ${p.ref}`} className="w-full min-w-64 rounded-xl border border-line bg-surface px-3 py-2 text-small" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
            </section>
          ) : null}

          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4">
            <label className="flex items-center gap-2 text-small">
              <input type="checkbox" name="silent" className="size-4" />
              {t("stc.silent")}
            </label>
            <span className="text-meta text-muted">{t("stc.notifyHint")}</span>
            <SubmitButton pendingText={t("stc.applying")} className="ms-auto">
              {t("stc.apply")}
            </SubmitButton>
          </div>
        </form>
      ) : (
        <Alert tone="info">{t("stc.nothingToApply")}</Alert>
      )}

      {plan.conflicts.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-title font-semibold">{t("stc.conflictsTitle", { n: plan.conflicts.length })}</h2>
          <p className="text-small text-muted">{t("stc.conflictsHint")}</p>
          <TableScroll>
              <table className="w-full min-w-[860px] text-small">
                <caption className="sr-only">{t("stc.conflictsTitle", { n: plan.conflicts.length })}</caption>
                {head(["stc.col.ref", "col.client", "stc.col.template", "stc.col.stcId", "stc.col.platform", "stc.col.stc"])}
                <tbody>
                  {plan.conflicts.map((p) => (
                    <tr key={`${p.id}-${p.stcId}`} className="border-t border-hair">
                      {itemCells(p)}
                      <td className={td}>{p.platformStatus ? t.x(`rv.${p.platformStatus}`) : "—"}</td>
                      <td className={td} dir="ltr">
                        {p.stcStatus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
        </section>
      ) : null}

      {plan.notFound.length ? (
        <details className="rounded-2xl border border-line bg-surface p-4">
          <summary className="cursor-pointer text-small font-semibold">{t("stc.notFoundTitle", { n: plan.notFound.length })}</summary>
          <p className="mt-2 text-small text-muted">{t("stc.notFoundHint")}</p>
          <TableScroll inset className="mt-3">
            <table className="w-full min-w-[640px] text-small">
              <caption className="sr-only">{t("stc.notFoundTitle", { n: plan.notFound.length })}</caption>
              <thead className="bg-canvas-2 text-meta text-muted">
                <tr>
                  <th scope="col" className={th}>{t("stc.col.stcId")}</th>
                  <th scope="col" className={th}>{t("stc.col.template")}</th>
                  <th scope="col" className={th}>{t("stc.col.stc")}</th>
                </tr>
              </thead>
              <tbody>
                {plan.notFound.map((r) => (
                  <tr key={r.stcId} className="border-t border-hair">
                    <td className={`${td} font-mono text-meta`}><span dir="ltr">{r.stcId}</span></td>
                    <td className={td} dir="auto">
                      <div>{r.sender}</div>
                      <div className="text-meta text-muted">{r.templateName}</div>
                    </td>
                    <td className={td} dir="ltr">{r.stcStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </details>
      ) : null}
    </div>
  );
}
