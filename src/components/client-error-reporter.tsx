"use client";

import { useEffect } from "react";
import { causeOfStatus, newReference, type FailureCause } from "@/lib/client-failure";

/** يرسل خطأ المتصفح إلى سجل التشغيل. لا يرمي شيئاً ولا ينتظر الرد. */
export function reportClientError(kind: string, info: { message?: string; stack?: string; digest?: string; failure?: Partial<ActionFailure> }) {
  try {
    const body = JSON.stringify({
      kind,
      message: (info.message ?? "").slice(0, 1000),
      stack: (info.stack ?? "").slice(0, 4000),
      digest: info.digest ?? null,
      cause: info.failure?.cause ?? null,
      status: info.failure?.status ?? null,
      server: info.failure?.server ?? null,
      ray: info.failure?.ray ?? null,
      path: window.location.pathname,
    });
    void origFetch()("/api/client-log", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    // لا شيء
  }
}

/**
 * خطأ يُصلحه تحميل الصفحة من جديد:
 * - فشل تحميل ملف JavaScript من ملفات الموقع (شبكة متقطعة، أو بوابة حماية في شبكة العميل تحجبه).
 * - صفحة فُتحت قبل تحديث السيرفر ثم أرسلت إجراءً لم يعد موجوداً ("Server Action … was not found").
 */
export function isChunkLoadError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    name === "ChunkLoadError" ||
    /Failed to load chunk|Loading chunk [\w-]+ failed|Importing a module script failed|error loading dynamically imported module|Server Action "?[\w-]*"? was not found on the server|Failed to find Server Action/i.test(msg)
  );
}

const RELOAD_KEY = "tdr:chunk-reload";

/**
 * يعيد تحميل الصفحة مرة واحدة عند فشل تحميل ملف، فيجلب المتصفح الملفات من جديد.
 * مرة واحدة لكل صفحة خلال دقيقتين، حتى لا تدخل الصفحة في حلقة إعادة تحميل إن كان الحجب دائماً.
 * يرجع true إن أعاد التحميل.
 */
export function reloadOnceForChunkError(): boolean {
  try {
    const path = window.location.pathname;
    const raw = window.sessionStorage.getItem(RELOAD_KEY);
    const last = raw ? (JSON.parse(raw) as { path?: string; at?: number }) : null;
    if (last?.path === path && typeof last.at === "number" && Date.now() - last.at < 120_000) return false;
    window.sessionStorage.setItem(RELOAD_KEY, JSON.stringify({ path, at: Date.now() }));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

// ── مراقبة ردود الـ server actions ──────────────────────────────────────────
// رسالة Next "An unexpected response was received from the server" لا تقول ما الذي وصل.
// نراقب طلبات الـ actions، فإن جاء الرد بغير نوع RSC (صفحة HTML من Cloudflare أو proxy، أو 4xx/5xx)
// نسجّل رقم الحالة ونوع المحتوى وعنوان الصفحة التي وصلت، فنعرف مصدره.

export type ActionFailure = { cause: FailureCause; status: number | null; server: string | null; ray: string | null; ref: string; at: number };
let lastFailure: ActionFailure | null = null;

/** آخر إجراء فشل قبل لحظات: صفحة الخطأ تأخذ منه رقم المرجع ورمز الحالة، وتسجّل سببه. */
export function recentActionFailure(): ActionFailure | null {
  return lastFailure && Date.now() - lastFailure.at < 15_000 ? lastFailure : null;
}

function noteFailure(cause: FailureCause, status: number | null, server: string | null = null, ray: string | null = null): ActionFailure {
  lastFailure = { cause, status, server, ray, ref: newReference(), at: Date.now() };
  return lastFailure;
}

type FetchFn = typeof window.fetch;
let original: FetchFn | null = null;
const origFetch = (): FetchFn => original ?? window.fetch.bind(window);

function actionIdOf(init?: RequestInit): string | null {
  const h = init?.headers;
  if (!h) return null;
  if (h instanceof Headers) return h.get("next-action");
  if (Array.isArray(h)) return h.find(([k]) => k.toLowerCase() === "next-action")?.[1] ?? null;
  for (const [k, v] of Object.entries(h)) if (k.toLowerCase() === "next-action") return String(v);
  return null;
}

/** وصف مختصر لما وصل بدل رد التطبيق: العنوان وبداية النص، دون أي بيانات من النموذج المرسَل. */
async function describeBody(res: Response): Promise<string> {
  try {
    const text = (await res.clone().text()).slice(0, 20_000);
    const title = text.match(/<title[^>]*>([^<]{0,200})<\/title>/i)?.[1]?.trim();
    const plain = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
    return [title ? `title="${title}"` : "", plain ? `text="${plain}"` : ""].filter(Boolean).join(" ");
  } catch {
    return "";
  }
}

function watchActions(send: (kind: string, message: string, failure: ActionFailure) => void) {
  if (original) return;
  original = window.fetch.bind(window);
  const base = original;
  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
    const actionId = actionIdOf(init);
    if (!actionId) return base(input, init);
    let res: Response;
    try {
      res = await base(input, init);
    } catch (err) {
      send("action-network", `Server action request failed before any response: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)} · action=${actionId.slice(0, 12)} · online=${navigator.onLine}`, noteFailure("network", null));
      throw err;
    }
    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("text/x-component") && !res.redirected) {
      const ray = res.headers.get("cf-ray");
      const server = res.headers.get("server");
      const failure = noteFailure(causeOfStatus(res.status), res.status, server, ray);
      void describeBody(res).then((body) =>
        send(
          "action-response",
          `Unexpected server action response: status=${res.status}${res.statusText ? ` ${res.statusText}` : ""} · content-type=${type || "none"}${server ? ` · server=${server}` : ""}${ray ? ` · cf-ray=${ray}` : ""} · action=${actionId.slice(0, 12)}${body ? ` · ${body}` : ""}`,
          failure,
        ),
      );
    }
    return res;
  } as FetchFn;
}

/** يلتقط أخطاء JavaScript غير المعالَجة في متصفح العميل (حتى 5 في الصفحة الواحدة)، وردود الـ actions غير المتوقعة. */
export function ClientErrorReporter() {
  useEffect(() => {
    let sent = 0;
    const send = (kind: string, message: string, stack?: string, failure?: ActionFailure) => {
      if (sent++ >= 5) return;
      reportClientError(kind, { message, stack, digest: failure?.ref, failure });
    };
    watchActions((kind, message, failure) => send(kind, message, undefined, failure));
    const onError = (e: ErrorEvent) => {
      send("window-error", e.message || "error", e.error instanceof Error ? e.error.stack : `${e.filename}:${e.lineno}:${e.colno}`);
      if (isChunkLoadError(e.error ?? e.message)) reloadOnceForChunkError();
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r: unknown = e.reason;
      send("unhandled-rejection", r instanceof Error ? `${r.name}: ${r.message}` : String(r), r instanceof Error ? r.stack : undefined);
      if (isChunkLoadError(r)) reloadOnceForChunkError();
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
