/**
 * الجوال السعودي بالصيغة الدولية فقط: 966 ثم 9 أرقام تبدأ بـ 5 (مثل 966552889989).
 * الأرقام الدولية الأخرى غير مقبولة. نتسامح فقط مع المسافات والشرطات وعلامة + وما يضيفه Excel (.0).
 */
export const MOBILE_PATTERN = /^9665\d{8}$/;

export function normalizeMobile(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  const text = String(input)
    .trim()
    .replace(/\.0+$/, "") // رقم خزّنه Excel كرقم
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // أرقام عربية
    .replace(/[\s\-().+\u200e\u200f\u202a-\u202e]/g, "");
  return MOBILE_PATTERN.test(text) ? text : null;
}

/** 966XXXXXX989 للعرض في الواجهة (الرمز الدولي وآخر 3 أرقام فقط). */
export function maskMobile(mobile: string) {
  return `${mobile.slice(0, 3)}${"X".repeat(Math.max(0, mobile.length - 6))}${mobile.slice(-3)}`;
}
