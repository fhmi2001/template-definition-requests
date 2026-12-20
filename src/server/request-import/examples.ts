/**
 * أمثلة ورقة «Examples» في نموذج رفع الطلبات: قالب عربي وآخر إنجليزي لكل نوع رسالة.
 * كل مثال يجتاز شروط المنصة (evaluateTemplate) — راجع الاختبار في scripts عند تعديلها.
 * أسماء المتغيرات تُكتب في النص كما في Var Name تماماً، كما يفعل العميل.
 */
export type ImportExample = {
  /** نوع الرسالة بالعربي والإنجليزي */
  kind: string;
  senderName: string;
  senderType: "Service" | "Advertisement" | "Awareness";
  templateName: string;
  description: string;
  message: string;
  /** Awareness only: STC's Company Name box */
  companyName?: string;
  vars: { name: string; type: string; length: number }[];
  /** الشروط التي يحققها المثال (بلغة المثال) */
  covers: string;
};

export const IMPORT_EXAMPLES: ImportExample[] = [
  {
    kind: "رسالة تحقق OTP",
    senderName: "SALAFA",
    senderType: "Service",
    templateName: "otp_login_ar",
    description: "رمز التحقق لتسجيل الدخول إلى التطبيق",
    message: "رمز التحقق لتسجيل الدخول إلى تطبيق سلفة هو OTP_CODE، صالح لمدة 5 دقائق. لا تشارك الرمز مع أي شخص.",
    vars: [{ name: "OTP_CODE", type: "NUMBER", length: 6 }],
    covers: "اسم الجهة + الغرض من الرمز + مدة الصلاحية + تحذير عدم المشاركة. بلا روابط (رسالة تحقق مالية). النوع Service.",
  },
  {
    kind: "OTP verification message",
    senderName: "SALAFA",
    senderType: "Service",
    templateName: "otp_login_en",
    description: "Verification code to sign in to the app",
    message: "Your Salafa app sign-in verification code is OTP_CODE. It is valid for 5 minutes. Do not share this code with anyone.",
    vars: [{ name: "OTP_CODE", type: "NUMBER", length: 6 }],
    covers: "Names the company + the purpose of the code + validity period + do-not-share warning. No links (financial OTP). Type Service.",
  },
  {
    kind: "رسالة مالية",
    senderName: "EXBANK",
    senderType: "Service",
    templateName: "card_debit_ar",
    description: "إشعار بعملية خصم من الحساب",
    message: "بنك المثال: تم خصم مبلغ AMOUNT من حسابك المنتهي بـ ACC_LAST4 بتاريخ TXN_DATE. إذا لم تقم بهذه العملية اتصل بنا فوراً على 8001234567.",
    vars: [
      { name: "AMOUNT", type: "FORMATTED VALUE", length: 15 },
      { name: "ACC_LAST4", type: "NUMBER", length: 4 },
      { name: "TXN_DATE", type: "FORMATTED VALUE", length: 16 },
    ],
    covers: "إشعار بعملية تمت وليس عرضاً ترويجياً، لذلك النوع Service. حتى 5 متغيرات. المبالغ والتواريخ بنوع FORMATTED VALUE. لا يبدأ النص بمتغير ولا متغيرات متجاورة.",
  },
  {
    kind: "Financial message",
    senderName: "EXBANK",
    senderType: "Service",
    templateName: "card_debit_en",
    description: "Notification of a debit from the account",
    message: "Example Bank: AMOUNT was debited from your account ending ACC_LAST4 on TXN_DATE. If you did not make this transaction, call us now on 8001234567.",
    vars: [
      { name: "AMOUNT", type: "FORMATTED VALUE", length: 15 },
      { name: "ACC_LAST4", type: "NUMBER", length: 4 },
      { name: "TXN_DATE", type: "FORMATTED VALUE", length: 16 },
    ],
    covers: "A notice of a completed transaction, not a promotion, so the type is Service. Up to 5 variables. Amounts and dates use FORMATTED VALUE. Text does not start with a variable; no adjacent variables.",
  },
  {
    kind: "رسالة دعائية",
    senderName: "EXSHOP",
    senderType: "Advertisement",
    templateName: "promo_month_end_ar",
    description: "عرض خصم نهاية الشهر",
    message: "متجر المثال يقدم لك خصم DISCOUNT على جميع المنتجات حتى نهاية الشهر. تسوّق الآن عبر https://example.com/offers?code=PROMO_CODE",
    vars: [
      { name: "DISCOUNT", type: "FORMATTED VALUE", length: 4 },
      { name: "PROMO_CODE", type: "URL", length: 10 },
    ],
    covers: "محتوى ترويجي فعلاً (عرض وخصم)، لذلك النوع Advertisement. متغيران كحد أقصى. أطوال المتغيرات لا تتجاوز 40% من النص الثابت. رابط كامل يبدأ بـ https:// بلا اختصار، ومتغير الرابط ملاصق له. اسم المرسل 8 خانات أو أقل.",
  },
  {
    kind: "Promotional message",
    senderName: "EXSHOP",
    senderType: "Advertisement",
    templateName: "promo_month_end_en",
    description: "Month-end discount offer",
    message: "Example Store offers you DISCOUNT off all products until the end of the month. Shop now at https://example.com/offers?code=PROMO_CODE",
    vars: [
      { name: "DISCOUNT", type: "FORMATTED VALUE", length: 4 },
      { name: "PROMO_CODE", type: "URL", length: 10 },
    ],
    covers: "Genuinely promotional (an offer and a discount), so the type is Advertisement. Up to 2 variables. Variable lengths stay within 40% of the fixed text. Full link starting with https://, no shortener, link variable attached to it. Sender name 8 characters or fewer.",
  },
  {
    kind: "رسالة توعوية",
    senderName: "EXHEALTH",
    senderType: "Awareness",
    templateName: "flu_vaccine_ar",
    description: "التوعية بلقاح الإنفلونزا الموسمية",
    message: "نذكّركم بأهمية أخذ لقاح الإنفلونزا الموسمية قبل CAMPAIGN_END للوقاية من المضاعفات. احجز موعدك عبر تطبيق المثال.",
    companyName: "وزارة المثال",
    vars: [{ name: "CAMPAIGN_END", type: "FORMATTED VALUE", length: 10 }],
    covers: "محتوى توعوي بلا بيع ولا عرض، لذلك النوع Awareness. متغيران كحد أقصى. أطوال المتغيرات لا تتجاوز 40% من النص الثابت. اسم الشركة في عمود Company Name كما في السجل التجاري أو جزء منه، وليس داخل نص الرسالة.",
  },
  {
    kind: "Awareness message",
    senderName: "EXHEALTH",
    senderType: "Awareness",
    templateName: "flu_vaccine_en",
    description: "Seasonal flu vaccine awareness",
    message: "A reminder to get the seasonal flu vaccine before CAMPAIGN_END to prevent complications. Book your appointment in the Example app.",
    companyName: "Example Ministry",
    vars: [{ name: "CAMPAIGN_END", type: "FORMATTED VALUE", length: 10 }],
    covers: "Awareness content with no sale or offer, so the type is Awareness. Up to 2 variables. Variable lengths stay within 40% of the fixed text. The company name goes in the Company Name column, as registered or part of it, not inside the message.",
  },
];

/** أخطاء شائعة رُفضت فعلاً، بجانب الصيغة الصحيحة. */
export const IMPORT_MISTAKES: { mistake: string; fix: string }[] = [
  {
    mistake: "رمز التحقق: OTP_CODE / Verification code: OTP_CODE — لا يذكر الجهة ولا الغرض / no company, no purpose",
    fix: "رمز التحقق لتسجيل الدخول إلى تطبيق سلفة هو OTP_CODE، صالح لمدة 5 دقائق. لا تشارك الرمز مع أي شخص.",
  },
  {
    mistake: "إشعار إيداع رصيد بنوع Advertisement / A balance-deposit notice sent as Advertisement",
    fix: "إشعار الرصيد أو العملية = Service. الإعلاني للعروض والترويج فقط / Balance or transaction notices = Service. Advertisement is for offers and promotion only.",
  },
  {
    mistake: "رابط مختصر مثل https://bit.ly/3xYz / A shortened link such as https://bit.ly/3xYz",
    fix: "الرابط الكامل: https://example.com/offers / The full link: https://example.com/offers",
  },
  {
    mistake: "النص يبدأ بمتغير: CUSTOMER_NAME، طلبك جاهز / Text starts with a variable",
    fix: "عزيزنا CUSTOMER_NAME، طلبك جاهز / Dear CUSTOMER_NAME, your order is ready",
  },
  {
    mistake: "متغيران متجاوران: AMOUNT CURRENCY / Two adjacent variables",
    fix: "متغير واحد بنوع FORMATTED VALUE يحمل «150.00 ريال» / One FORMATTED VALUE variable holding «150.00 SAR»",
  },
  {
    mistake: "رمز تحقق لعملية دفع بلا مبلغ ولا مستفيد: رمز التحقق للدفع OTP_CODE / A payment OTP with no amount or beneficiary",
    fix: "رمز التحقق OTP_CODE لتأكيد دفع AMOUNT لدى MERCHANT في سلفة. لا تشاركه مع أحد. / Your Salafa code OTP_CODE confirms paying AMOUNT to MERCHANT. Do not share it.",
  },
  {
    mistake: "رسالة تحقق بلغتين في سطر واحد، أو الإنجليزية أولاً / A two-language OTP on one line, or English first",
    fix: "العربية في السطر الأول والإنجليزية في سطر مستقل بعده / Arabic on the first line, English on its own line after it",
  },
  {
    mistake: "ترك عمود فارغ في صف القالب / Leaving a column empty in a template row",
    fix: "كل الأعمدة إلزامية، وأعمدة المتغيرات لكل متغير موجود في النص / All columns are required; variable columns for every variable in the text",
  },
];
