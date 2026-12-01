/** رسائل التحقق (OTP) والمعاملات المالية: كشف بالكلمات لتحديد ما يستحق الفحص وقاعدة منع الروابط. */
const OTP = /تحقق|التحقق|رمز\s*(?:ال)?(?:دخول|تأكيد|مرور)|كلمة\s*(?:ال)?مرور\s*(?:ال)?مؤقت|\botp\b|verification|one[-\s]?time|passcode|auth(?:entication)?\s*code/iu;
const FINANCIAL =
  /مبلغ|ريال|\bsar\b|تحويل|حوالة|شراء|عملية|عمليه|دفع|سداد|بطاق|مدفوعات|مشتريات|رصيد|حساب\s*(?:بنكي|مصرفي)|payment|transfer|purchase|amount|\bcard\b|transaction|\bpay\b/iu;

const strip = (s: string) => s.replace(/#\s*var\s*\d{1,3}\s*#|\{\{\s*\d{1,3}\s*\}\}/gi, " ");

export const isOtpMessage = (text: string) => OTP.test(strip(text));
export const hasFinancialInfo = (text: string) => FINANCIAL.test(strip(text));
/** رسالة تحقق فيها معلومات مالية: تُطبَّق عليها شروط منع الرابط ومبلغ العملية والمستفيد. */
export const isFinancialOtp = (text: string) => isOtpMessage(text) && hasFinancialInfo(text);
/** ما يستحق فحص الذكاء الاصطناعي في النطاق الافتراضي. */
export const looksSensitive = (text: string) => isOtpMessage(text) || hasFinancialInfo(text);
