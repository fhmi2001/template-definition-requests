import type { Params } from "@/i18n/types";

/** الحد الأقصى لعدد المتغيرات في ملف الإكسل (لكل العملاء). الشروط نفسها تُطبَّق على كل قالب كما في المنصة. */
export const IMPORT_MAX_VARIABLES = 10;
/** الحد الأقصى لعدد القوالب في الملف الواحد (الفحص بالذكاء الاصطناعي وزمن الاستجابة). */
export const IMPORT_MAX_ROWS = 200;
export const MAX_REQUEST_FILE_BYTES = 2 * 1024 * 1024;
export const IMPORT_PLEDGE_MAX_BYTES = 4 * 1024 * 1024;
/** صلاحية المعاينة بالساعات. */
export const IMPORT_TTL_HOURS = 24;

/** ملاحظة على صف: مفتاح رسالة (أو نص) مع متغيراتها، تُترجم عند العرض. sub = سطر تفصيلي تابع للسابق. */
export type Note = { level: "error" | "warning" | "info"; k: string; p?: Params; sub?: boolean };

export type RowInput = {
  /** رقم الصف في الإكسل */
  row: number;
  senderName: string;
  senderType: string;
  awarenessClientName: string;
  templateName: string;
  templateDescription: string;
  message: string;
  vars: { name: string; type: string; length: string }[];
};

/** pass: مجتاز. needsPledge: مجتاز بشرط خطاب التعهد (استثناء). needsName: توعوي ينتظر اسم الجهة. fail: غير مجتاز. */
export type Verdict = "pending" | "pass" | "needsPledge" | "needsName" | "fail";

export type RowResult = {
  input: RowInput;
  verdict: Verdict;
  notes: Note[];
  /** اسم المرسل كما هو مسجّل عند العميل */
  senderName?: string;
  exceptions?: string[];
  /** ينتظر فحص الذكاء الاصطناعي (يجري على دفعات مع شريط تقدم) */
  aiPending?: boolean;
  /** حان دوره في الفحص الذكي: لا يبدأ إلا بعد اجتياز كل القوالب شروط الفحص دون ذكاء اصطناعي، أو بطلب العميل */
  aiQueued?: boolean;
  /** البيانات المنظَّفة التي تُقدَّم كما هي (للصفوف غير الفاشلة) */
  data?: {
    senderId: string;
    senderType: string;
    awarenessClientName: string | null;
    templateName: string;
    templateDescription: string;
    content: string;
    variables: { type: string | null; length: number | null }[];
    /** اسم كل متغير كما كتبه العميل، بنفس ترتيب ظهوره في النص */
    varNames?: string[];
    customerType: string | null;
  };
};

/** قالب سُجّل (أو تعذّر تسجيله) في خطوة التقديم: يُعرض في نافذة التقدم بكامل بياناته. */
export type AppliedItem = {
  row: number;
  status: "created" | "skipped";
  reference: string;
  senderName: string;
  senderType: string;
  customerType: string | null;
  awarenessClientName: string | null;
  templateName: string;
  templateDescription: string;
  content: string;
  variables: { name: string; type: string | null; length: number | null }[];
  /** نص السبب مترجماً (عند التخطي) */
  reason?: string;
};

export type ApplyOutcome = {
  row: number;
  status: "created" | "skipped";
  referenceNo?: number;
  /** سبب عدم التقديم */
  reason?: Note;
};
