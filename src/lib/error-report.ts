import { isFailureCause, type FailureCause } from "@/lib/client-failure";

/**
 * تنبيه الأخطاء: إيميل للإدارة 8 صباحاً و8 مساءً بتوقيت الرياض، فقط إن وُجدت أخطاء تستوجب المراجعة.
 * لا يُحسب ما يحله العميل بنفسه (شبكته، صفحة قديمة، ملف كبير) ولا ضجيج المتصفح وزيارات الفحص الآلي.
 */
export const REVIEW_CAUSES = ["blocked", "unavailable", "badResponse", "server", "page"] as const satisfies readonly FailureCause[];
type ReviewCause = (typeof REVIEW_CAUSES)[number];

export type ErrorRow = {
  id: string;
  createdAt: Date;
  source: string;
  action: string;
  actor: string;
  clientId: string | null;
  path: string | null;
  message: string | null;
  digest: string | null;
  metadata: unknown;
};

export type ErrorGroup = { cause: ReviewCause; count: number; first: Date; last: Date; clients: { id: string | null; n: number }[]; refs: string[]; pages: string[]; message: string | null };

/** سبب يستوجب المراجعة، أو null. */
export function reviewCause(r: ErrorRow): ReviewCause | null {
  if (r.source === "action") return "server";
  // زيارات فحص آلي لصفحات غير موجودة
  if (r.source === "server") return r.action.includes("/_not-found") ? null : "server";
  const cause = r.metadata && typeof r.metadata === "object" ? (r.metadata as { cause?: unknown }).cause : null;
  return isFailureCause(cause) && (REVIEW_CAUSES as readonly string[]).includes(cause) ? (cause as ReviewCause) : null;
}

/** المعرّفات في المسار تختلف بين الطلبات: نجمع الصفحة الواحدة باسم واحد. */
const pageOf = (path: string | null) => (path ?? "").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "…").split("?")[0];

/** الخطأ الواحد يُسجَّل أكثر من مرة (الرد، وصفحة الخطأ، والخادم) بالمرجع نفسه: يُعدّ مرة واحدة. */
export function groupErrors(rows: ErrorRow[]): ErrorGroup[] {
  const events = new Map<string, ErrorRow & { cause: ReviewCause }>();
  for (const r of rows) {
    const cause = reviewCause(r);
    if (!cause) continue;
    const key = r.digest || `id:${r.id}`;
    const prev = events.get(key);
    // رقم خطأ الخادم (digest) يتكرر لنفس الخطأ مع عملاء مختلفين، فالتكرار المقصود هو ما وقع خلال دقيقة لنفس العميل
    if (prev && (prev.clientId === r.clientId || !prev.clientId || !r.clientId) && Math.abs(+r.createdAt - +prev.createdAt) < 60_000) {
      if (prev.source === "client" && r.source !== "client") prev.message = r.message;
      prev.clientId ??= r.clientId;
      continue;
    }
    events.set(prev ? `${key}:${r.id}` : key, { ...r, cause });
  }
  const groups = new Map<string, ErrorGroup & { by: Map<string | null, number> }>();
  for (const e of [...events.values()].sort((a, b) => +a.createdAt - +b.createdAt)) {
    // أخطاء المنصة نفسها تُفصل حسب نصها؛ وما عداها حسب السبب
    const detail = e.cause === "server" || e.cause === "page" ? (e.message ?? "").split("\n")[0].slice(0, 200) : "";
    const k = `${e.cause}|${detail}`;
    const g = groups.get(k) ?? { cause: e.cause, count: 0, first: e.createdAt, last: e.createdAt, clients: [], refs: [] as string[], pages: [] as string[], message: detail || null, by: new Map<string | null, number>() };
    g.count++;
    g.last = e.createdAt;
    g.by.set(e.clientId, (g.by.get(e.clientId) ?? 0) + 1);
    if (e.digest) g.refs = [e.digest, ...g.refs.filter((x) => x !== e.digest)].slice(0, 5);
    const page = pageOf(e.path);
    if (page && !g.pages.includes(page) && g.pages.length < 5) g.pages.push(page);
    groups.set(k, g);
  }
  return [...groups.values()]
    .map(({ by, ...g }) => ({ ...g, clients: [...by].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n) }))
    .sort((a, b) => b.count - a.count);
}

const HALF_DAY = 12 * 3_600_000;
/** فترة التنبيه: من الموعد السابق إلى الموعد الحالي (8 ص / 8 م بالرياض = 5 / 17 بتوقيت UTC). */
export function reportWindow(now: Date): { from: Date; to: Date } {
  const shift = 5 * 3_600_000;
  // سماح 10 دقائق إن شغّل المجدوِل المهمة قبل الموعد بقليل
  const to = Math.floor((now.getTime() + 600_000 - shift) / HALF_DAY) * HALF_DAY + shift;
  return { from: new Date(to - HALF_DAY), to: new Date(to) };
}
