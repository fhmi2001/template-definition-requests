import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./button-styles";

/**
 * الأسطح والروابط المشتركة. الملف بلا "use client" عن قصد: معظم صفحات الإدارة
 * مكوّنات خادم، وهذه المكوّنات بلا حالة ولا خطّافات فتعمل على الجانبين.
 */

/** قشرة البطاقة: الزوايا والحدّ والسطح وحدها. الحشو والتخطيط يبقيان لموضع الاستدعاء. */
export const CARD_SHELL = "rounded-2xl border border-line bg-surface";

const SCROLL = "overflow-x-auto";

/**
 * حاوية جدول قابلة للتمرير أفقياً.
 *
 * tabIndex={0} ثابت لا اختياري: الجدول أوسع من حاويته على الشاشات الضيّقة،
 * ومستخدم الماوس يسحبه ومستخدم اللمس يمسحه، أما مستخدم لوحة المفاتيح فلا يصل
 * للأعمدة الأخيرة إلا إن كانت الحاوية نفسها قابلة للتركيز (WCAG 2.1.1).
 * كانت هذه عشر حاويات مكسورة قبل aa7971a، كلّ واحدة قراراً منسياً على حدة،
 * فصار القرار واحداً في المكوّن. محطة تنقّل زائدة فوق جدول فيه روابط ثمنٌ مقبول
 * مقابل ألّا تتكرّر المسألة في كل جدول جديد.
 *
 * لا تُستعمل لشرائط التنقّل القابلة للتمرير: تلك عناصرها روابط، والتركيز يدخلها أصلاً.
 *
 * inset: جدول داخل بطاقة، فيستعير سطحها ويكتفي بزوايا أصغر.
 */
export function TableScroll({
  inset,
  as: As = "div",
  className,
  children,
  ...rest
}: Omit<ComponentProps<"div">, "children"> & { inset?: boolean; as?: "div" | "section"; children: ReactNode }) {
  return (
    <As tabIndex={0} className={cx(SCROLL, inset ? "rounded-xl border border-line" : CARD_SHELL, className)} {...rest}>
      {children}
    </As>
  );
}

const TEXT_LINK = "text-brand-600 underline-offset-4 hover:underline";

/** رابط نصّي داخل النص. bold للروابط التي تحمل اسم السجل نفسه (رقم طلب، اسم عميل). */
export function TextLink({ bold, className, ...rest }: ComponentProps<typeof Link> & { bold?: boolean }) {
  return <Link className={cx(TEXT_LINK, bold && "font-semibold", className)} {...rest} />;
}

/** نفس نمط TextLink لرابط خارجي (<a>): الروابط إلى ملف أو نطاق آخر لا تمرّ بالمُوجِّه. */
export function TextLinkExternal({ bold, className, ...rest }: ComponentProps<"a"> & { bold?: boolean }) {
  return <a className={cx(TEXT_LINK, bold && "font-semibold", className)} {...rest} />;
}
