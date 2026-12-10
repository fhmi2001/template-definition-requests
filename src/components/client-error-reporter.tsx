"use client";

import { useEffect } from "react";

/** يرسل خطأ المتصفح إلى سجل التشغيل. لا يرمي شيئاً ولا ينتظر الرد. */
export function reportClientError(kind: string, info: { message?: string; stack?: string; digest?: string }) {
  try {
    const body = JSON.stringify({
      kind,
      message: (info.message ?? "").slice(0, 1000),
      stack: (info.stack ?? "").slice(0, 4000),
      digest: info.digest ?? null,
      path: window.location.pathname,
    });
    void fetch("/api/client-log", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    // لا شيء
  }
}

/** يلتقط أخطاء JavaScript غير المعالَجة في متصفح العميل (حتى 5 في الصفحة الواحدة). */
export function ClientErrorReporter() {
  useEffect(() => {
    let sent = 0;
    const send = (kind: string, message: string, stack?: string) => {
      if (sent++ >= 5) return;
      reportClientError(kind, { message, stack });
    };
    const onError = (e: ErrorEvent) => send("window-error", e.message || "error", e.error instanceof Error ? e.error.stack : `${e.filename}:${e.lineno}:${e.colno}`);
    const onRejection = (e: PromiseRejectionEvent) => {
      const r: unknown = e.reason;
      send("unhandled-rejection", r instanceof Error ? `${r.name}: ${r.message}` : String(r), r instanceof Error ? r.stack : undefined);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
