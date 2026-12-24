/**
 * سبب الخطأ. لا يُعرض للعميل: يُسجَّل في سجل التشغيل وحده، ونصه في i18n: logs.cause.<cause> و logs.fix.<cause>.
 */
export const FAILURE_CAUSES = ["blocked", "outdated", "network", "tooLarge", "unavailable", "badResponse", "server", "page"] as const;
export type FailureCause = (typeof FAILURE_CAUSES)[number];
export const isFailureCause = (v: unknown): v is FailureCause => (FAILURE_CAUSES as readonly unknown[]).includes(v);

/** يترجم رقم حالة رد غير متوقع (وصل بدل رد المنصة) إلى سبب. */
export function causeOfStatus(status: number): FailureCause {
  if (status === 403 || status === 406) return "blocked"; // حماية الخادم رفضت الطلب قبل وصوله للمنصة
  if (status === 404 || status === 409) return "outdated"; // صفحة فُتحت قبل تحديث المنصة، فالإجراء لم يعد موجوداً
  if (status === 413) return "tooLarge";
  if (status === 429 || status >= 500) return "unavailable";
  return "badResponse";
}

/** رقم مرجع قصير يُقرأ بالهاتف: بلا 0/O و1/I. يُحفظ بنفسه في سجل التشغيل، فيُبحث به مباشرة. */
export function newReference(): string {
  const abc = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `E-${Array.from(bytes, (b) => abc[b % abc.length]).join("")}`;
}
