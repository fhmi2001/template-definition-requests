"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { applyImportStepAction, cancelRequestImportAction, checkImportStepAction, saveAwarenessNamesAction, uploadImportPledgeAction } from "@/actions/request-imports";
import {
  adminApplyImportStepAction,
  adminCancelRequestImportAction,
  adminCheckImportStepAction,
  adminSaveAwarenessNamesAction,
  adminUploadPledgeAction,
} from "@/actions/admin-request-uploads";
import { initialState } from "@/lib/action-state";
import { Alert, ConfirmButton, SubmitButton } from "@/components/ui";
import { buttonClass } from "@/components/button-styles";
import { markTokens, variableTypeCode } from "@/lib/template-rules";
import type { AppliedItem } from "@/lib/request-import";

/** رفع خطاب التعهد الواحد للدفعة. */
export function PledgeUpload({ importId, uploadedName, admin = false }: { importId: string; uploadedName: string | null; admin?: boolean }) {
  const [state, action] = useActionState((admin ? adminUploadPledgeAction : uploadImportPledgeAction).bind(null, importId), initialState);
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

/**
 * التقديم: زر يفتح نافذة تأكيد ثم نافذة تقدم تسجّل القوالب على دفعات (10 في كل خطوة)
 * وتعرض كل قالب سُجّل بكامل بياناته. إن أُغلقت الصفحة في منتصفها تُستأنف عند فتحها (resume).
 */
export function ImportDecision({ importId, count, canApply, resume, admin = false }: { importId: string; count: number; canApply: boolean; resume: boolean; admin?: boolean }) {
  // admin: الرفع من الإدارة نيابةً عن العميل يستخدم إجراءات الإدارة (نفس المنطق بصلاحية المشرف)
  const applyStep = admin ? adminApplyImportStepAction : applyImportStepAction;
  const router = useRouter();
  const t = useT();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [stage, setStage] = useState<"idle" | "confirm" | "running" | "done" | "error">(resume && canApply ? "running" : "idle");
  const [items, setItems] = useState<AppliedItem[]>([]);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(count);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setStage("running");
    setError(null);
    for (let guard = 0; guard < 300; guard++) {
      // مهلة لكل خطوة وإعادة محاولة تلقائية: الخطوة آمنة للإعادة ولا تكرر قالباً سُجّل
      let r: Awaited<ReturnType<typeof applyImportStepAction>> | null = null;
      for (let tries = 0; tries < 3 && !r; tries++) {
        r = await Promise.race([
          applyStep(importId).catch(() => null),
          new Promise<null>((res) => setTimeout(() => res(null), 45_000)),
        ]);
      }
      if (!r) return (setError(t("ri.apply.failed")), setStage("error"));
      if (!r.ok) return (setError(r.error), setStage("error"));
      const got = r.items;
      setItems((p) => [...p, ...got.filter((g) => !p.some((x) => x.row === g.row))]);
      setDone(r.done);
      setTotal(r.total);
      if (r.finished) return setStage("done");
    }
  }

  useEffect(() => {
    if (resume && canApply && !started.current) {
      started.current = true;
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (stage !== "idle" && !d.open) d.showModal();
    if (stage === "idle" && d.open) d.close();
  }, [stage]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [items.length]);

  const skippedN = items.filter((i) => i.status === "skipped").length;
  const created = done - skippedN;
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 100;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {canApply ? (
          <button type="button" className={buttonClass("primary")} onClick={() => setStage("confirm")}>
            {t("ri.submitN", { n: count })}
          </button>
        ) : null}
        {resume ? null : (
          <form action={(admin ? adminCancelRequestImportAction : cancelRequestImportAction).bind(null, importId)}>
            <ConfirmButton message={t("ri.cancelConfirm")}>{t("common.cancel")}</ConfirmButton>
          </form>
        )}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="apply-title"
        onCancel={(e) => (stage === "idle" || stage === "confirm" ? setStage("idle") : e.preventDefault())}
        className="m-auto w-[min(96vw,1100px)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_24px_48px_-24px_rgb(0_0_0/0.5)] backdrop:bg-night/50"
      >
        {stage === "confirm" ? (
          <div className="flex max-w-[460px] flex-col gap-6 p-6">
            <p id="apply-title" className="text-body">{t("ri.confirmSubmit", { n: count })}</p>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" autoFocus onClick={() => setStage("idle")} className={buttonClass("secondary")}>{t("common.cancel")}</button>
              <button type="button" onClick={() => void run()} className={buttonClass("primary")}>{t("ri.submitN", { n: count })}</button>
            </div>
          </div>
        ) : stage === "idle" ? null : (
          <div className="flex max-h-[90vh] flex-col gap-4 p-5" aria-live="polite">
            <h2 id="apply-title" className="text-title font-bold">{t("ri.apply.title")}</h2>
            {stage === "done" ? (
              <Alert tone={created > 0 ? "success" : "warning"}>{t("ri.apply.complete", { created: done - skippedN, skipped: skippedN })}</Alert>
            ) : (
              <>
                <p className="text-meta text-ink-2">{t("ri.apply.progress", { done, total })}</p>
                <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-3 w-full overflow-hidden rounded-full bg-canvas-2">
                  <div className="h-full rounded-full bg-brand-600 transition-all duration-500" style={{ width: `${pct}%` }} />
                </div>
                <span className="text-meta tabular-nums text-muted">{pct}%</span>
                {stage === "running" ? <p className="text-meta text-muted">{t("ri.apply.keepOpen")}</p> : null}
              </>
            )}
            {error ? <Alert>{error}</Alert> : null}
            <h3 className="text-small font-semibold text-ink-2">{t("ri.apply.registered")} <span className="tabular-nums">({items.length})</span></h3>
            <div ref={listRef} className="min-h-[120px] flex-1 overflow-auto rounded-xl border border-line">
              <table className="w-full min-w-[820px] table-fixed border-collapse text-small">
                <colgroup>
                  <col className="w-[104px]" />
                  <col className="w-[150px]" />
                  <col className="w-[130px]" />
                  <col className="w-[210px]" />
                  <col />
                </colgroup>
                <thead className="sticky top-0 bg-canvas-2 text-meta text-muted">
                  <tr>
                    {(["ri.col.reference", "ri.col.template", "ri.col.senderInfo", "ri.col.message", "ri.col.variables"] as const).map((k) => (
                      <th key={k} className="border-b border-line px-3 py-2 text-start font-semibold">{t(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-muted">{t("ri.apply.empty")}</td></tr>
                  ) : null}
                  {items.map((i) => (
                    <tr key={i.row} className="border-b border-line align-top last:border-b-0">
                      <td className="px-3 py-3">
                        <div dir="ltr" className="font-mono font-semibold">{i.reference}</div>
                        <div className="text-meta tabular-nums text-muted">#{i.row}</div>
                        {i.status === "skipped" ? <div className="mt-1 text-meta text-danger-700">{i.reason}</div> : null}
                      </td>
                      <td className="px-3 py-3">
                        <div dir="auto" className="font-semibold">{i.templateName || "—"}</div>
                        <div dir="auto" className="mt-1 whitespace-pre-wrap text-meta text-muted">{i.templateDescription || "—"}</div>
                      </td>
                      <td className="px-3 py-3">
                        <div dir="ltr" className="font-mono">{i.senderName || "—"}</div>
                        <div dir="ltr" className="mt-1 text-meta text-ink-2">{i.senderType || "—"}</div>
                        {i.customerType ? <div dir="ltr" className="text-meta text-muted">{i.customerType}</div> : null}
                        {i.awarenessClientName ? <div dir="auto" className="mt-1 text-meta">{i.awarenessClientName}</div> : null}
                      </td>
                      <td className="px-3 py-3">
                        <div dir="auto" className="whitespace-pre-wrap rounded-lg border border-line bg-canvas-2 px-2.5 py-2 leading-relaxed">{markTokens(i.content)}</div>
                      </td>
                      <td className="px-3 py-3">
                        {i.variables.length ? (
                          <ul className="flex flex-col gap-2">
                            {i.variables.map((v, k) => (
                              <li key={k} className="flex flex-col rounded-lg bg-canvas-2 px-2 py-1.5">
                                <span className="flex items-center justify-between gap-2">
                                  <span dir="ltr" className="font-mono text-meta font-semibold">#Var{k + 1}#</span>
                                  <span dir="auto" className="truncate text-meta">{v.name || "—"}</span>
                                </span>
                                <span dir="ltr" className="text-meta text-muted">{variableTypeCode(v.type) || "—"} · {t("ri.col.varLength")} {v.length ?? "—"}</span>
                              </li>
                            ))}
                          </ul>
                        ) : <span className="text-muted">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap justify-end gap-3">
              {stage === "error" ? <button type="button" className={buttonClass("secondary")} onClick={() => void run()}>{t("ri.retry")}</button> : null}
              {stage === "done" ? (
                <button type="button" autoFocus className={buttonClass("primary")} onClick={() => (dialogRef.current?.close(), router.refresh())}>{t("ri.apply.back")}</button>
              ) : null}
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}

/** اسم الجهة (Client Name) لكل قالب من نوع Awareness: شرط لقبول القالب. */
export function AwarenessNames({ importId, rows, admin = false }: { importId: string; rows: { row: number; sender: string; template: string }[]; admin?: boolean }) {
  const [state, action] = useActionState((admin ? adminSaveAwarenessNamesAction : saveAwarenessNamesAction).bind(null, importId), initialState);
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
              className="min-w-[240px] flex-1 rounded-xl border border-field bg-surface px-3 py-2 text-body"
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

/** يشغّل الفحص خطوة بخطوة مع شريط تقدم، ثم يحدّث الصفحة لعرض النتيجة. */
export function CheckProgress({ importId, total, initialDone, admin = false }: { importId: string; total: number; initialDone: number; admin?: boolean }) {
  const checkStep = admin ? adminCheckImportStepAction : checkImportStepAction;
  const router = useRouter();
  const t = useT();
  const [done, setDone] = useState(initialDone);
  const [phase, setPhase] = useState<"rules" | "ai">(initialDone === 0 ? "rules" : "ai");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    if (started.current === attempt) return;
    started.current = attempt;
    let cancelled = false;
    (async () => {
      try {
        for (let guard = 0; guard < 500 && !cancelled; guard++) {
          // مهلة لكل خطوة وإعادة محاولة تلقائية (قد تُقطع الدالة بمهلة الخادم؛ الخطوة آمنة للإعادة)
          let r: Awaited<ReturnType<typeof checkImportStepAction>> | null = null;
          for (let tries = 0; tries < 3 && !r && !cancelled; tries++) {
            r = await Promise.race([
              checkStep(importId).catch(() => null),
              new Promise<null>((res) => setTimeout(() => res(null), 40_000)),
            ]);
          }
          if (!r) return setError(t("ri.checkFailed"));
          if (!r.ok) return setError(r.error);
          if (r.phase === "done") {
            setDone(r.total);
            return router.refresh();
          }
          setPhase("ai");
          setDone(r.done);
        }
      } catch {
        if (!cancelled) setError(t("ri.checkFailed"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, importId, router, t]);

  // الخطوة الأولى (الشروط) تُحسب 10% من الشريط، والباقي للفحص الذكي
  const pct = phase === "rules" ? 5 : Math.min(100, Math.round(10 + (total ? (done / total) * 90 : 90)));
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-6" aria-live="polite">
      <h2 className="text-title font-bold">{t("ri.checkingTitle")}</h2>
      <p className="text-meta text-ink-2">{phase === "rules" ? t("ri.phaseRules") : t("ri.phaseAi", { done, total })}</p>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-3 w-full overflow-hidden rounded-full bg-canvas-2">
        <div className="h-full rounded-full bg-brand-600 transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-meta tabular-nums text-muted">{pct}%</span>
      {error ? (
        <div className="flex flex-col gap-2">
          <Alert>{error}</Alert>
          <div>
            <button type="button" className="rounded-xl border border-field px-4 py-2 text-small" onClick={() => (setError(null), setAttempt((a) => a + 1))}>
              {t("ri.retry")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
