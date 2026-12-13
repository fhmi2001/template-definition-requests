"use client";

import { useEffect } from "react";
import { useT } from "@/i18n/client";
import { isChunkLoadError, reloadOnceForChunkError, reportClientError } from "@/components/client-error-reporter";

/**
 * صفحة الخطأ للعميل والمشرف: بدل صفحة المتصفح المبهمة، رسالة واضحة ورقم خطأ يرسله العميل للدعم،
 * والخطأ نفسه يُسجَّل في سجل التشغيل بالرقم ذاته.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => {
    const chunk = isChunkLoadError(error);
    // فشل تحميل ملف: نعيد تحميل الصفحة مرة واحدة تلقائياً، ونسجّل ذلك في الرسالة.
    const reloading = chunk && reloadOnceForChunkError();
    reportClientError("error-page", { message: `${error.message}${reloading ? " · auto-reload" : chunk ? " · auto-reload skipped (already tried)" : ""}`, stack: error.stack, digest: error.digest });
  }, [error]);
  const now = new Date().toISOString().replace("T", " ").slice(0, 19);
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[560px] flex-col justify-center gap-5 px-6 py-16">
      <h1 className="text-page font-bold">{t("err.title")}</h1>
      <p className="text-body text-ink-2">{t("err.body")}</p>
      <dl className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-5 text-small">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted">{t("err.ref")}</dt>
          <dd dir="ltr" className="select-all font-mono font-semibold">{error.digest ?? "—"}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted">{t("err.time")}</dt>
          <dd dir="ltr" className="select-all font-mono">{now} UTC</dd>
        </div>
      </dl>
      <p className="text-meta text-muted">{t("err.hint")}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => reset()} className="inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-5 text-control font-semibold text-white hover:bg-brand-700">
          {t("err.retry")}
        </button>
        <a href="/" className="inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-surface px-5 text-control font-semibold text-ink hover:bg-canvas-2">
          {t("err.home")}
        </a>
      </div>
    </main>
  );
}
