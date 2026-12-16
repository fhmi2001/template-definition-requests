"use client";

import { useEffect } from "react";

/**
 * خطأ في الإطار العام نفسه (قبل تحميل اللغة والتنسيقات): صفحة مستقلة بلغتين وتنسيق داخلي،
 * ترسل الخطأ إلى سجل التشغيل وتعرض رقمه.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // فشل تحميل ملف: إعادة تحميل الصفحة مرة واحدة خلال دقيقتين (المنطق نفسه في client-error-reporter، مكرر هنا عمداً
    // لأن هذه الصفحة تعمل حين يفشل الإطار العام نفسه).
    let reloading = false;
    try {
      const chunk = error?.name === "ChunkLoadError" || /Failed to load chunk|Loading chunk [\w-]+ failed|Server Action "?[\w-]*"? was not found on the server|Failed to find Server Action/i.test(String(error?.message));
      if (chunk) {
        const key = "tdr:chunk-reload";
        const last = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as { path?: string; at?: number } | null;
        const path = window.location.pathname;
        if (!(last?.path === path && typeof last.at === "number" && Date.now() - last.at < 120_000)) {
          window.sessionStorage.setItem(key, JSON.stringify({ path, at: Date.now() }));
          reloading = true;
        }
      }
    } catch {
      // لا شيء
    }
    try {
      void fetch("/api/client-log", {
        method: "POST",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({ kind: "global-error", message: `${String(error.message).slice(0, 960)}${reloading ? " · auto-reload" : ""}`, stack: String(error.stack ?? "").slice(0, 4000), digest: error.digest ?? null, path: window.location.pathname }),
      }).catch(() => {});
    } catch {
      // لا شيء
    }
    if (reloading) window.location.reload();
  }, [error]);
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f4f6f5", color: "#2d2d2d" }}>
        <main style={{ maxWidth: 560, margin: "0 auto", padding: "64px 24px", lineHeight: 1.8 }}>
          <h1 style={{ fontSize: 26, margin: "0 0 12px" }}>حدث خطأ غير متوقع</h1>
          <p style={{ margin: "0 0 6px" }}>نعتذر عن ذلك. أعد المحاولة، وإن تكرر الخطأ أرسل رقم الخطأ التالي إلى مسؤول حسابك.</p>
          <p dir="ltr" style={{ margin: "0 0 16px", textAlign: "right" }}>Something went wrong. Please try again, and if it happens again send the reference below to your account manager.</p>
          <p dir="ltr" style={{ fontFamily: "monospace", fontWeight: 700, background: "#fff", border: "1px solid #e2e6e3", borderRadius: 12, padding: "12px 16px", userSelect: "all" }}>
            {error.digest ?? "—"} · {new Date().toISOString().replace("T", " ").slice(0, 19)} UTC
          </p>
          <button type="button" onClick={() => reset()} style={{ marginTop: 8, minHeight: 44, padding: "0 20px", borderRadius: 12, border: 0, background: "#22804e", color: "#fff", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
            إعادة المحاولة · Try again
          </button>
        </main>
      </body>
    </html>
  );
}
