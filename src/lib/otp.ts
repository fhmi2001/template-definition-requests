/** رسائل التحقق (OTP) والمعاملات المالية: كشف بالكلمات لتحديد ما يستحق الفحص وقاعدة منع الروابط. */
const OTP =
  /تحقق|التحقق|رمز\s*(?:ال)?(?:دخول|تأكيد|مرور|تفعيل|سري)|كود\s*(?:ال)?(?:تحقق|تفعيل|دخول|تأكيد)|كلمة\s*(?:ال)?مرور\s*(?:ال)?مؤقت|لمرة\s*واحدة|\botp\b|\bpin\b|verification|verify|one[-\s]?time|passcode|auth(?:entication)?\s*code|(?:activation|login|sign[-\s]?in|security|access|confirmation)\s*code/iu;
const FINANCIAL =
  /مبلغ|ريال|\bsar\b|تحويل|حوالة|شراء|عملية|عمليه|دفع|سداد|بطاق|مدفوعات|مشتريات|رصيد|حساب\s*(?:بنكي|مصرفي)|إيداع|ايداع|محفظ|تم\s*خصم|استرداد|مسترد|فاتور|قسط|أقساط|اقساط|تمويل|قرض|سحب\s*(?:مبلغ|نقدي)|payment|transfer|purchase|amount|\bcard\b|transaction|\bpay\b|wallet|balance|deposit|credited|debited|withdraw|refund|invoice|instal+ment|\bloan\b|financing/iu;

const strip = (s: string) => s.replace(/#\s*var\s*\d{1,3}\s*#|\{\{\s*\d{1,3}\s*\}\}/gi, " ");

export const isOtpMessage = (text: string) => OTP.test(strip(text));
export const hasFinancialInfo = (text: string) => FINANCIAL.test(strip(text));
/** رسالة تحقق فيها معلومات مالية: تُطبَّق عليها شروط منع الرابط ومبلغ العملية والمستفيد. */
export const isFinancialOtp = (text: string) => isOtpMessage(text) && hasFinancialInfo(text);
/** ما يستحق فحص الذكاء الاصطناعي في النطاق الافتراضي. */
export const looksSensitive = (text: string) => isOtpMessage(text) || hasFinancialInfo(text);

/** Words of each language in one line (variables and links removed). A brand name alone does not make a line bilingual. */
function lineWords(line: string) {
  const clean = line.replace(/#Var\d+#/gi, " ").replace(/https?:\/\/\S+/gi, " ");
  return {
    ar: (clean.match(/[\u0621-\u064A\u0671-\u06D3]{2,}/g) ?? []).length,
    en: (clean.match(/[A-Za-z]{2,}/g) ?? []).length,
  };
}

/**
 * A verification message written in Arabic and English must put Arabic first, each language on its own line.
 * Returns null when the message is not bilingual, otherwise the problems found.
 */
export function otpLanguageLayout(text: string): { arabicFirst: boolean; ownLines: boolean } | null {
  const lines = text.split(/\r?\n/).map(lineWords).filter((w) => w.ar + w.en > 0);
  const ar = lines.reduce((n, w) => n + w.ar, 0);
  const en = lines.reduce((n, w) => n + w.en, 0);
  if (ar < 3 || en < 3) return null; // one language (a brand name in the other does not count)
  const ownLines = !lines.some((w) => w.ar >= 3 && w.en >= 3);
  // Which language opens the message: the first line written in one language (a mixed line is its own problem).
  const first = lines.find((w) => !(w.ar >= 3 && w.en >= 3) && w.ar !== w.en);
  const arabicFirst = !first || first.ar > first.en;
  return { arabicFirst, ownLines };
}
