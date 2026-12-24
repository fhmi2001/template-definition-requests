"use client";

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { isChunkLoadError, recentActionFailure, reloadOnceForChunkError, reportClientError } from "@/components/client-error-reporter";
import { newReference, type FailureCause } from "@/lib/client-failure";

type Info = { ref: string; status: number | null; time: string; reload: boolean };

/** الأسباب التي لا تنفع معها إعادة المحاولة في الصفحة المفتوحة نفسها: يلزم تحميلها من جديد. */
const NEEDS_RELOAD: FailureCause[] = ["outdated", "badResponse", "page"];

// توقيت الرياض، كما في سجل التشغيل
const stamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/**
 * صفحة الخطأ للعميل والمشرف: رقم مرجع ورمز الحالة والتاريخ والوقت، دون ذكر السبب.
 * السبب والحل يظهران في سجل التشغيل وحده، بالبحث عن رقم المرجع نفسه.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    const chunk = isChunkLoadError(error);
    const failure = error.digest ? null : recentActionFailure();
    const cause: FailureCause = failure?.cause ?? (error.digest ? "server" : chunk ? "outdated" : "page");
    const ref = failure?.ref ?? error.digest ?? newReference();
    // فشل تحميل ملف: نعيد تحميل الصفحة مرة واحدة تلقائياً، ونسجّل ذلك في الرسالة.
    const reloading = chunk && reloadOnceForChunkError();
    reportClientError("error-page", {
      message: `${error.message}${reloading ? " · auto-reload" : chunk ? " · auto-reload skipped (already tried)" : ""}`,
      stack: error.stack,
      digest: ref,
      failure: { ...failure, cause },
    });
    setInfo({ ref, status: failure?.status ?? (error.digest ? 500 : null), time: stamp.format(new Date()), reload: NEEDS_RELOAD.includes(cause) });
  }, [error]);
  const rows: [string, string][] = info
    ? [[t("err.ref"), info.ref], ...(info.status ? ([[t("err.status"), String(info.status)]] as [string, string][]) : []), [t("err.time"), info.time]]
    : [];
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[560px] flex-col justify-center gap-5 px-6 py-16">
      <h1 className="text-page font-bold">{t("err.title")}</h1>
      <p className="text-body text-ink-2">{t("err.body")}</p>
      {info ? (
        <dl className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-5 text-small">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-wrap items-baseline justify-between gap-x-4">
              <dt className="text-muted">{k}</dt>
              <dd dir="ltr" className="select-all font-mono font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="text-meta text-muted">{t("err.hint")}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => (info?.reload ? window.location.reload() : reset())} className="inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-5 text-control font-semibold text-white hover:bg-brand-700">
          {t("err.retry")}
        </button>
        <a href="/" className="inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-surface px-5 text-control font-semibold text-ink hover:bg-canvas-2">
          {t("err.home")}
        </a>
      </div>
    </main>
  );
}
