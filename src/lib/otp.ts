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
