"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { applyRequestImportAction, cancelRequestImportAction, checkImportStepAction, saveAwarenessNamesAction, uploadImportPledgeAction, beginVerifyAction, verifyStepAction } from "@/actions/request-imports";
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

export function ImportDecision({ importId, count, canApply, verify }: { importId: string; count: number; canApply: boolean; verify: boolean }) {
  const [state, action] = useActionState(applyRequestImportAction.bind(null, importId), initialState);
  const t = useT();
  return (
    <div className="flex flex-col gap-3">
      {state.error ? <Alert>{state.error}</Alert> : null}
      <div className="flex flex-wrap items-center gap-2">
        {canApply ? (
          <form action={verify ? beginVerifyAction.bind(null, importId) : action}>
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

/** يشغّل الفحص خطوة بخطوة مع شريط تقدم، ثم يحدّث الصفحة لعرض النتيجة. */
export function CheckProgress({ importId, total, initialDone }: { importId: string; total: number; initialDone: number }) {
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
              checkImportStepAction(importId).catch(() => null),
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
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-6" aria-live="polite">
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

/** إعادة التحقق قبل التقديم: شريط تقدم؛ عند ظهور أخطاء جديدة تعود النتائج، وإلا تُقدَّم القوالب المجتازة. */
export function VerifyProgress({ importId }: { importId: string }) {
  const router = useRouter();
  const t = useT();
  const [pct, setPct] = useState(5);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    if (started.current === attempt) return;
    started.current = attempt;
    let cancelled = false;
    const results = `/requests/import/${importId}`;
    (async () => {
      try {
        for (let guard = 0; guard < 500 && !cancelled; guard++) {
          let r: Awaited<ReturnType<typeof verifyStepAction>> | null = null;
          for (let tries = 0; tries < 3 && !r && !cancelled; tries++) {
            r = await Promise.race([verifyStepAction(importId).catch(() => null), new Promise<null>((res) => setTimeout(() => res(null), 40_000))]);
          }
          if (!r) return setError(t("ri.checkFailed"));
          if (!r.ok) return setError(r.error);
          if (r.phase === "verify") {
            setPct(Math.min(95, Math.round(5 + (r.total ? (r.done / r.total) * 90 : 90))));
            continue;
          }
          if (r.phase === "errors") return router.replace(`${results}?tab=failed`);
          setPct(98);
          const applied = await applyRequestImportAction(importId, initialState);
          if (applied?.error) return setError(applied.error);
          return router.replace(results);
        }
      } catch {
        if (!cancelled) setError(t("ri.checkFailed"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, importId, router, t]);

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-6" aria-live="polite">
      <h2 className="text-title font-bold">{t("ri.verifyTitle")}</h2>
      <p className="text-meta text-ink-2">{t("ri.verifyBody")}</p>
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
