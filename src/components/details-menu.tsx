"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * قائمة منسدلة عائمة مبنية على <details> الأصلي، مع ما يتوقّعه المستخدم من أي قائمة:
 * الإغلاق بـEscape (مع إعادة التركيز إلى الزر الذي فتحها) والإغلاق بالنقر خارجها.
 *
 * تحسين تدريجي بحت: بدون JavaScript تبقى <details> تفتح وتُغلق بالنقر وبلوحة المفاتيح،
 * ويبقى aria-expanded مُدَاراً من المتصفح. لا تستعملها للأكورديونات داخل تدفّق الصفحة —
 * تلك لا يصحّ أن تُغلق بالنقر خارجها.
 */
export function DetailsMenu({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !el.open) return;
      el.open = false;
      // التركيز يعود إلى summary: لولا ذلك لسقط إلى body وبدأ Tab من أول المستند.
      el.querySelector("summary")?.focus();
    };
    // pointerdown لا click: يُغلق القائمة قبل أن يُفعّل النقر ما تحتها.
    const onPointerDown = (e: PointerEvent) => {
      if (el.open && !el.contains(e.target as Node)) el.open = false;
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  return (
    <details ref={ref} className={className}>
      {children}
    </details>
  );
}
