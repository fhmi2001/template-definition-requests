import type { ReactNode } from "react";

/**
 * الرسالة كما ستصل على جوال المستلم: اسم المرسل فوق فقاعة رسالة.
 * تُستخدم لمعاينة نص القالب ولنموذج المثال في صفحة الدخول.
 */
export function MessageBubble({
  sender,
  meta,
  size = "md",
  children,
  className = "",
}: {
  sender?: string | null;
  /** سطر صغير تحت الفقاعة (مثل عدد الأحرف) */
  meta?: ReactNode;
  /**
   * lg: الفقاعة بطلة القسم لا عنصراً فيه — للوحة التعريف في شاشة الدخول وحدها.
   * المقاسان من سلّم النصّ نفسه (text-body وtext-title)، لا أحجام مخترعة لهذا الموضع.
   * الافتراضي md، فلا يتغيّر شيء في معاينة الطلب أو في صفحة المحتوى.
   */
  size?: "md" | "lg";
  children: ReactNode;
  className?: string;
}) {
  const lg = size === "lg";
  return (
    <figure className={`flex flex-col ${lg ? "gap-3" : "gap-2"} ${className}`}>
      {sender ? (
        <figcaption className={`flex items-center ${lg ? "gap-2.5" : "gap-2"}`}>
          <span
            aria-hidden="true"
            className={`flex flex-none items-center justify-center rounded-full bg-brand-600 font-bold text-white ${lg ? "size-9 text-small" : "size-7 text-meta"}`}
          >
            {sender.trim().charAt(0).toUpperCase()}
          </span>
          <span dir="ltr" className={`font-mono font-semibold text-ink ${lg ? "text-small" : "text-meta"}`}>
            {sender}
          </span>
        </figcaption>
      ) : null}
      <div
        dir="auto"
        className={`relative max-w-full self-start rounded-[20px] rounded-ss-md border border-brand-200 bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.04)] ${
          lg ? "px-6 py-5 text-title leading-9" : "px-4 py-3 text-body leading-8"
        }`}
      >
        {children}
      </div>
      {meta ? <div className="text-meta text-muted">{meta}</div> : null}
    </figure>
  );
}

/** متغير داخل نص الرسالة (#Var1#) معزول باتجاه LTR. */
export function TokenChip({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <span
      dir="ltr"
      className="mx-0.5 inline-flex items-baseline gap-1 rounded-md bg-brand-50 px-1.5 align-baseline font-mono text-[0.85em] font-medium text-brand-700 ring-1 ring-inset ring-brand-200"
    >
      {children}
      {note}
    </span>
  );
}
