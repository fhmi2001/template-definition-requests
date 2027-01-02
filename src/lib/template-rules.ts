/**
 * شروط قبول نص قالب رسائل الجوال.
 * وحدة واحدة تعمل في المتصفح (تحقق لحظي) وفي الخادم (تحقق نهائي قبل الحفظ والتقديم)،
 * فلا يمكن تجاوزها بالتلاعب بالصفحة.
 *
 * المتغير يُكتب في النص بالصيغة #Var1#، #Var2#... ويُرقَّم حسب ترتيب ظهوره.
 * الصيغة القديمة {{1}} تُقبل أيضاً وتُحوَّل تلقائياً إلى #Var1#.
 */
import { isShortenerHost, URL_SHORTENERS } from "./url-shorteners";
import { mentionsDonation } from "./content-review";
import { isFinancialOtp, isOtpMessage, otpLanguageLayout } from "./otp";
import type { Msg, T } from "@/i18n/translate";

export const TEMPLATE_MAX_LENGTH = 1000;
/** الحد الأساسي لعدد المتغيرات (غير الخدمي). */
export const MAX_VARIABLES = 2;
/** الحد للرسالة الخدمية لكل الجهات (تحديث 13 ديسمبر 2026). */
export const MAX_VARIABLES_SERVICE = 5;
/**
 * الحد الأقصى لعدد المتغيرات حسب نوع المرسل (Service | Awareness | Warning | Advertisement):
 * الخدمي 5 لكل الجهات، وغيره 2 لكل الجهات. ما فوق الخمسة في الخدمي للحكومي والبنك فقط، بخطاب تعهد (pledgeApplies).
 */
export const maxVariablesFor = (senderType: string | null | undefined, _customerType?: string | null) =>
  senderType === "Service" ? MAX_VARIABLES_SERVICE : MAX_VARIABLES;
/** المزود يحسب: مجموع أطوال المتغيرات ÷ طول النص الثابت (بمسافاته)، ولا يقبل أكثر من 40%. لا يُطبَّق على الخدمي. */
const MAX_VARIABLE_RATIO = 0.4;
/** حد طول المتغير الواحد لكل الجهات وكل الأنواع، بلا استثناء. */
export const MAX_VARIABLE_LENGTH = 30;
/** أكبر رقم يُقبل في حقل الطول؛ ما فوق 30 يُرفض في القاعدة 5. */
export const VARIABLE_LENGTH_CEILING = 500;

export const VARIABLE_TYPES = [
  { value: "NUMBER", key: "varType.NUMBER" },
  { value: "TEXT", key: "varType.TEXT" },
  { value: "ALPHANUMERIC", key: "varType.ALPHANUMERIC" },
  { value: "URL", key: "varType.URL" },
  /** قيمة منسّقة: حروف عربية وإنجليزية، أرقام غربية وشرقية، مسافات ورموز (منها رموز العملات)، مثل «1,250.50 رس» أو «13/12 - 9:40م». */
  { value: "FORMATTED", key: "varType.FORMATTED" },
  /** إيموجي. */
  { value: "EMOJI", key: "varType.EMOJI" },
] as const;
export type VariableType = (typeof VARIABLE_TYPES)[number]["value"];
/**
 * الاسم الظاهر لنوع المتغير في ملف الإكسل وجداوله: ALPHANUMERIC يظهر «TEXT & NUMBER».
 * القيمة المخزّنة تبقى ALPHANUMERIC (قاعدة البيانات والربط مع المزوّد لا يتغيران).
 */
export const TEXT_AND_NUMBER = "TEXT & NUMBER";
/** الاسم الظاهر لـ FORMATTED في الإكسل. */
export const FORMATTED_VALUE = "FORMATTED VALUE";
export const variableTypeCode = (type: string | null | undefined) => {
  const up = type?.toUpperCase();
  return up === "ALPHANUMERIC" ? TEXT_AND_NUMBER : up === "FORMATTED" ? FORMATTED_VALUE : (type ?? "");
};
/** يقرأ نوع المتغير كما كُتب في الإكسل (بأي صيغة)، ويعيد القيمة المخزّنة أو النص كما هو إن لم يُعرف. */
export const parseVariableType = (raw: string): string => {
  const typed = raw.toUpperCase().replace(/[\s_&-]+/g, "");
  if (/^TEXT(?:AND)?NUMBERS?$/.test(typed)) return "ALPHANUMERIC";
  if (/^FORMATTED(?:VALUES?)?$/.test(typed)) return "FORMATTED";
  if (/^EMOJIS?$/.test(typed)) return "EMOJI";
  return typed;
};
export type VariableSpec = { type: VariableType | null; length: number | null };

export const variableTypeLabel = (t: T, type: string | null) => {
  const k = VARIABLE_TYPES.find((v) => v.value === type)?.key;
  return k ? t(k) : "—";
};
export const isVariableType = (t: unknown): t is VariableType => VARIABLE_TYPES.some((v) => v.value === t);

/** Bulk edit: the highest variable number offered in the list. */
export const RETYPE_MAX_NUMBER = 10;
/** Which variables a bulk change of type or length touches: all of them, those of one current type, or the one with this number. */
export type VariableTarget = { kind: "all" } | { kind: "type"; type: VariableType } | { kind: "number"; number: number };
/** Reads the list's value: "all", "type:TEXT" or "n:2". Anything else is null. */
export function parseVariableTarget(raw: string): VariableTarget | null {
  if (raw === "all") return { kind: "all" };
  const [kind, value = ""] = raw.split(":");
  if (kind === "type" && isVariableType(value)) return { kind: "type", type: value };
  const number = Number(value);
  if (kind === "n" && Number.isInteger(number) && number >= 1 && number <= RETYPE_MAX_NUMBER) return { kind: "number", number };
  return null;
}
/** Changes the type and/or length of the targeted variables only; what is not given stays as it is. */
export const changeVariables = (specs: VariableSpec[], target: VariableTarget, patch: Partial<VariableSpec>): VariableSpec[] =>
  specs.map((s, i) => (target.kind === "all" || (target.kind === "type" ? s.type === target.type : i + 1 === target.number) ? { ...s, ...patch } : s));

/** استثناءات الجهات الحكومية (الشروط 1 و4 و5) — كل منها يتطلب خطاب تعهد. */
const EXCEPTIONS = {
  MAX_VARIABLES: "exception.MAX_VARIABLES",
  STATIC_RATIO: "exception.STATIC_RATIO",
  VARIABLE_LENGTH: "exception.VARIABLE_LENGTH",
} as const;
export type ExceptionId = keyof typeof EXCEPTIONS;
/** اسم الاستثناء بلغة المستخدم (القيم غير المعروفة تُعرض كما هي). */
export const exceptionLabel = (t: T, id: string) => (id in EXCEPTIONS ? t(EXCEPTIONS[id as ExceptionId]) : id);

export const isGovernment = (customerType: string | null | undefined) => customerType?.trim().toLowerCase() === "government";
export const isBank = (customerType: string | null | undefined) => customerType?.trim().toLowerCase() === "bank";
/** الجهة الحكومية والبنك لهما الحكم نفسه: يُسمح لهما باستثناءات (عدد المتغيرات وطول المتغير)، ويلزم لتقديم الطلب خطاب تعهد PDF مرفوع عند استخدام أي منها. */
export const allowsExceptions = (customerType: string | null | undefined) => isGovernment(customerType) || isBank(customerType);
/**
 * خطاب التعهد له حالة واحدة فقط (تحديث 13 ديسمبر 2026): رسالة خدمية لجهة حكومية أو بنك،
 * يرفع حد المتغيرات فوق الخمسة بلا حد أقصى. لا استثناء للنسبة ولا لطول المتغير.
 */
export const pledgeApplies = (senderType: string | null | undefined, customerType: string | null | undefined) =>
  senderType === "Service" && allowsExceptions(customerType);

// -----------------------------------------------------------------------------
// المتغيرات في النص
// -----------------------------------------------------------------------------

/** #Var1# (بأي حالة أحرف ومسافات داخلها)، أو الصيغة القديمة {{1}}. */
const TOKEN_RE = /#\s*var\s*(\d{1,3})\s*#|\{\{\s*(\d{1,3})\s*\}\}/gi;
/** متغير مكتوب بشكل ناقص، مثل #Var1 أو Var1# */
const BROKEN_TOKEN_RE = /#\s*var\s*\d|var\s*\d{1,3}\s*#/i;
type Token = { number: number; start: number; end: number };

export const tokenText = (n: number) => `#Var${n}#`;

/**
 * سطر ثابت في نهاية الرسالة: Client Name عند نوع المرسل «توعوي».
 * لا يُكتب في مربع النص، بل يُضاف تلقائياً ولا يمكن حذفه. الأقواس تُزال حتى لا يُقرأ كمتغير.
 */
export function messageSignature(senderType: string | null | undefined, awarenessClientName: string | null | undefined) {
  if (senderType !== "Awareness" || !awarenessClientName) return null;
  const s = awarenessClientName
    .replace(/[{}]/g, "")
    .replace(/#(?=\s*var\s*\d)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return s || null;
}

/** نص الرسالة كاملاً: ما كتبه العميل، ثم السطر الثابت (إن وجد) في سطر جديد. */
export const composeMessage = (body: string, signature: string | null | undefined) =>
  signature ? `${body.replace(/\s+$/, "")}\n${signature}` : body;

/** توحيد نهايات الأسطر وإزالة رموز الاتجاه والمسافات الخفية (لا تظهر لكنها تُحسب في الطول). */
export const cleanTemplateText = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
export const charCount = (s: string) => Array.from(s).length;

/**
 * الرسالة كما تُرسل (النص + سطر Client Name للتوعوي) بصيغة موحّدة لمقارنة التكرار:
 * توحيد نهايات الأسطر، وحذف المسافات في نهاية كل سطر وفي بداية الرسالة ونهايتها. ما عدا ذلك مطابقة حرفية.
 */
export const comparableMessage = (body: string, signature: string | null | undefined) =>
  cleanTemplateText(composeMessage(body, signature))
    .split("\n")
    .map((line) => line.replace(/[ \t ]+$/, ""))
    .join("\n")
    .trim();

const LRM = "\u200E";

/**
 * للعرض فقط: علامة اتجاه غير مرئية (LRM) قبل كل متغير حتى يظهر #Var1# كما هو داخل النص العربي
 * (بدونها تظهر العلامة # في الجهة الأخرى). لا تُحفظ: cleanTemplateText يزيلها.
 */
export const markTokens = (text: string) => text.replace(TOKEN_RE, (m) => LRM + m);

/** موضع في النص الأصلي ← موضعه في النص المعروض بعد markTokens. */
export const markedIndex = (text: string, pos: number) => pos + findTokens(text).filter((t) => t.start < pos).length;

/** النص مقسّماً إلى أجزاء عادية ومتغيرات (لعزل المتغير عند العرض). */
export function splitTokens(text: string): { text: string; token: boolean }[] {
  const out: { text: string; token: boolean }[] = [];
  let last = 0;
  for (const t of findTokens(text)) {
    if (t.start > last) out.push({ text: text.slice(last, t.start), token: false });
    out.push({ text: text.slice(t.start, t.end), token: true });
    last = t.end;
  }
  if (last < text.length) out.push({ text: text.slice(last), token: false });
  return out;
}

/**
 * A placeholder written with a name (#GuestFirstName#, #Property Phone#) instead of #Var1#.
 * It is NOT a variable for the app: it gets no number, type or length, so it must not pass as plain text.
 * A lone hashtag (#offer) or two hashtags on one line (#offer and #sale) are not matched.
 */
const NAMED_PLACEHOLDER_RE = /#(\p{L}(?:[\p{L}\p{N}_.\- ]{0,38}[\p{L}\p{N}])?)#(?![\p{L}\p{N}])/gu;

/** Named placeholders in the text, in order of appearance, each one once. Links and #VarN# are ignored. */
export function findNamedPlaceholders(text: string): string[] {
  const rest = text.replace(URL_RE, " ").replace(TOKEN_RE, " ");
  return [...new Set([...rest.matchAll(NAMED_PLACEHOLDER_RE)].map((m) => m[0]))];
}

export function findTokens(text: string): Token[] {
  return [...text.matchAll(TOKEN_RE)].map((m) => ({ number: Number(m[1] ?? m[2]), start: m.index!, end: m.index! + m[0].length }));
}

/**
 * يعيد ترقيم المتغيرات حسب ترتيب ظهورها (#Var1# ثم #Var2#...)، ويرتب مواصفاتها بنفس الترتيب.
 * المتغير يحتفظ بنوعه وطوله إذا تغيّر رقمه (حذف متغير قبله، أو إضافة متغير في المنتصف).
 */
export function normalizeTemplate(text: string, specs: VariableSpec[]): { text: string; specs: VariableSpec[] } {
  const tokens = findTokens(text);
  const sequential = tokens.every((t, i) => t.number === i + 1 && text.slice(t.start, t.end) === tokenText(i + 1));
  if (sequential) {
    const next = tokens.map((_, i) => specs[i] ?? { type: null, length: null });
    return { text, specs: next };
  }
  const used = new Set<number>();
  let out = "";
  let last = 0;
  const next: VariableSpec[] = [];
  tokens.forEach((t, i) => {
    out += text.slice(last, t.start) + tokenText(i + 1);
    last = t.end;
    const old = !used.has(t.number) ? specs[t.number - 1] : undefined;
    used.add(t.number);
    next.push(old ?? { type: null, length: null });
  });
  out += text.slice(last);
  return { text: out, specs: next };
}

/** يقبل مواصفات المتغيرات من مصدر غير موثوق (نموذج أو JSON). */
export function sanitizeSpecs(raw: unknown): VariableSpec[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 100).map((v) => {
    const o = (v ?? {}) as Record<string, unknown>;
    const n = typeof o.length === "number" ? o.length : typeof o.length === "string" && o.length.trim() !== "" ? Number(o.length) : NaN;
    return { type: isVariableType(o.type) ? o.type : null, length: Number.isFinite(n) ? n : null };
  });
}

// -----------------------------------------------------------------------------
// الروابط
// -----------------------------------------------------------------------------

const COMMON_TLDS = new Set(
  (
    "com net org info biz sa ae kw qa bh om eg jo lb iq ma tn dz ly sy ps ye sd io co me app dev ai " +
    "online site store shop tech link live xyz click top club cloud us uk de fr it es nl ru in cn tv cc " +
    "gov edu mil int mobi pro name gg gl gd to ws la nu tk ml ga cf gq vip news blog page website space " +
    "world today email network digital media services solutions agency company group center " +
    "ca au nz jp kr sg my hk tw br mx za ng ke ch se dk fi pl pt gr ie eu tr pk asia travel bank health academy design studio art fm"
  ).split(" "),
);

/**
 * رابط يبدأ بـ http(s):// أو www.، أو اسم نطاق بلا بروتوكول (deewan.sa).
 * الحدود تُفحص بالأحرف اللاتينية فقط: النطاق الملتصق بكلمة عربية (زوروناdeewan.sa) يُكتشف أيضاً،
 * والبريد الإلكتروني (info@deewan.sa) لا يُعد رابطاً.
 */
const URL_RE =
  /(?:https?:\/\/|www\.)[^\s<>"'،؛]+|(?<![a-z0-9@._%+-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}(?::\d+)?(?:[/?#][^\s<>"'،؛]*)?(?![a-z0-9@])/gi;

const VAR_OPEN = "\uE000";
const VAR_CLOSE = "\uE001";
const VAR_MARK_RE = /\uE000(\d+)\uE001/g;

/** امتدادات هي أيضاً كلمات إنجليزية تبدأ بها جملة. */
const WORD_TLDS = new Set(
  ("to in it me us at be is no so my name info online site store shop tech link live click top club cloud app page news blog " +
    "website space world today email network digital media services solutions agency company group center travel bank health academy design studio art").split(" "),
);

/**
 * نقطة نهاية جملة بلا مسافة بعدها («confirmed.To cancel») وليست رابطاً: كلمتان فقط، والثانية كلمة
 * إنجليزية بحرف أول كبير وبقيتها صغيرة، ولا مسار ولا منفذ بعدها. «confirmed.to» و«example.com» تبقيان رابطين.
 */
const isSentenceBreak = (url: string) => {
  const tld = url.match(/^[a-z0-9-]+\.([A-Z][a-z]+)$/i)?.[1];
  return !!tld && /^[A-Z][a-z]+$/.test(tld) && WORD_TLDS.has(tld.toLowerCase());
};

type LinkFinding = { url: string; problem: "insecure" | "no-scheme" | "shortener" | "variable-host" | null; host: string };

/** يستخرج الروابط من النص (بما فيها الروابط بلا https:// مثل example.com) ويحكم على كل منها. */
export function findLinks(text: string): LinkFinding[] {
  const out: LinkFinding[] = [];
  // المتغير داخل الرابط يُستبدل مؤقتاً بعلامة لا تحتوي # (حتى لا يُقرأ كجزء # من الرابط)
  const marked = text.replace(TOKEN_RE, (_m, a?: string, b?: string) => `${VAR_OPEN}${a ?? b}${VAR_CLOSE}`);
  for (const m of marked.matchAll(URL_RE)) {
    let url = m[0];
    while (/[.,!?؟:;)\]»"']$/.test(url)) url = url.slice(0, -1);
    let lower = url.toLowerCase();
    const hasScheme = /^https?:\/\//.test(lower);
    let rest = lower.replace(/^https?:\/\//, "");
    // اسم النطاق ينتهي عند أول حرف غير لاتيني (رابط ملتصق بكلمة عربية بعده: https://bit.lyللمزيد)
    const rawHost = rest.split(/[/?#:]/)[0];
    const cutHost = rawHost.match(/^[a-z0-9.\uE000\uE001-]+/)?.[0];
    if (cutHost && cutHost.length < rawHost.length) {
      url = url.slice(0, url.length - rest.length + cutHost.length).replace(/\.+$/, "");
      lower = url.toLowerCase();
      rest = lower.replace(/^https?:\/\//, "");
    }
    const host = rest.split(/[/?#:]/)[0].replace(/^www\./, "");
    if (!hasScheme && !lower.startsWith("www.")) {
      // كلمة فيها نقطة: نعدّها رابطاً فقط إن كان امتدادها معروفاً أو كانت خدمة اختصار
      const tld = host.split(".").pop() ?? "";
      if (!COMMON_TLDS.has(tld) && !URL_SHORTENERS.has(host) && !isShortenerHost(host)) continue;
      if (isSentenceBreak(url) && !isShortenerHost(host)) continue;
    }
    let problem: LinkFinding["problem"] = null;
    url = url.replace(VAR_MARK_RE, (_m, n: string) => tokenText(Number(n)));
    if (host.includes(VAR_OPEN)) problem = "variable-host";
    else if (isShortenerHost(host)) problem = "shortener";
    else if (lower.startsWith("http://")) problem = "insecure";
    else if (!lower.startsWith("https://")) problem = "no-scheme";
    out.push({ url, problem, host });
  }
  return out;
}

/** هل في النص كلمة حقيقية (حرفان على الأقل)؟ النقاط والرموز والأرقام والمسافات وحدها لا تُعدّ نصاً ثابتاً. */
export const hasWord = (s: string) => /\p{L}[\p{L}\p{M}]+/u.test(s);

/**
 * هل ينتهي النص (قبل المتغير) برابط https:// كامل ملاصق للمتغير بلا مسافة؟
 * مثال صحيح: «...https://example.com/order?id=» ثم #Var2#. أما #Var2# وحده بعد مسافة أو نص فلا يصح.
 */
/** الرابط الأساسي (https://host[:port]) من الرابط الملاصق قبل المتغير، أو null. هو اسم/عينة متغير Link. */
export const linkBase = (before: string): string | null =>
  before.match(/(https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d+)?)[^\s]*$/i)?.[1] ?? null;

export const hasLinkPrefix = (before: string) => /https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d+)?[^\s]*$/i.test(before);

// -----------------------------------------------------------------------------
// التقييم
// -----------------------------------------------------------------------------

export type RuleStatus = "pass" | "fail" | "pending" | "note" | "exception";
export type RuleId = "text" | "maxVars" | "types" | "lengths" | "ratio" | "maxLength" | "edges" | "adjacent" | "links" | "donation" | "otp" | "otpLanguages" | "companyName" | "pledge";
export type RuleResult = { id: RuleId; number: number | null; title: Msg; status: RuleStatus; details: Msg[] };

export type TemplateStats = {
  variableCount: number;
  staticLength: number;
  variablesLength: number | null; // null إذا لم تُحدد كل الأطوال
  /** مجموع أطوال المتغيرات ÷ طول النص الثابت (0.4 = 40%) */
  variableRatio: number | null;
};

export type Evaluation = {
  rules: RuleResult[];
  stats: TemplateStats;
  exceptions: ExceptionId[];
  /** جهة لها استثناءات (حكومي أو بنك) */
  exempt: boolean;
  /** كل الشروط محققة (ولا يوجد ما ينتظر الإكمال)، وخطاب التعهد مرفوع إن لزم. */
  ok: boolean;
};

const pct = (r: number) => `${Math.round(r * 100)}%`;
const m = (k: Msg["k"], p?: Msg["p"]): Msg => (p ? { k, p } : { k });

export function evaluateTemplate(input: {
  /** ما كتبه العميل في مربع النص */
  text: string;
  /** سطر ثابت يُضاف في النهاية (Client Name للتوعوي). الشروط تُطبَّق على الرسالة كاملة */
  signature?: string | null;
  variables: VariableSpec[];
  customerType: string | null;
  /** نوع المرسل: يحدد حد المتغيرات (الخدمي 5) ويُلزم الإعلاني عند ذكر التبرع. */
  senderType?: string | null;
  hasPledge: boolean;
}): Evaluation {
  const text = composeMessage(input.text, input.signature);
  const trimmed = text.trim();
  const bodyEmpty = !input.text.trim();
  const exempt = pledgeApplies(input.senderType, input.customerType);
  const isService = input.senderType === "Service";
  // الاستثناء الوحيد: عدد متغيرات فوق الخمسة في رسالة خدمية لجهة حكومية أو بنك، ويُضيف شرط رفع خطاب التعهد (الشرط 11)
  const maxVars = maxVariablesFor(input.senderType, input.customerType);
  const tokens = findTokens(text);
  const specs = tokens.map((_, i) => input.variables[i] ?? { type: null, length: null });
  const names = tokens.map((_, i) => tokenText(i + 1));
  const exceptions: ExceptionId[] = [];
  const rules: RuleResult[] = [];

  // نص القالب
  {
    const details: Msg[] = [];
    let status: RuleStatus = "pass";
    const length = charCount(trimmed);
    if (bodyEmpty) {
      status = "pending";
      details.push(m("rules.text.empty"));
    } else if (length > TEMPLATE_MAX_LENGTH) {
      status = "fail";
      details.push(m("rules.text.tooLong", { length, max: TEMPLATE_MAX_LENGTH }));
    }
    const stray = text.replace(TOKEN_RE, " ");
    if (BROKEN_TOKEN_RE.test(stray)) {
      if (status === "pass") status = "note";
      details.push(m("rules.text.stray"));
    }
    const named = findNamedPlaceholders(text);
    if (named.length) {
      status = "fail";
      details.push(m("rules.text.named", { names: named }));
    }
    rules.push({ id: "text", number: null, title: m("rules.text.title"), status, details });
  }

  // 1) عدد المتغيرات
  {
    const n = tokens.length;
    let status: RuleStatus = "pass";
    const details = [n === 0 ? m("rules.noVars") : m("rules.maxVars.count", { n })];
    if (n > maxVars) {
      if (exempt) {
        status = "exception";
        exceptions.push("MAX_VARIABLES");
        details.push(m("rules.govAllowed"));
      } else {
        status = "fail";
        details.push(m("rules.maxVars.over", { max: maxVars, n: n - maxVars }));
      }
    }
    rules.push({ id: "maxVars", number: 1, title: m("rules.maxVars.title", { max: maxVars }), status, details });
  }

  // 2) نوع كل متغير
  {
    const missing = names.filter((_, i) => !specs[i].type);
    rules.push({
      id: "types",
      number: 2,
      title: m("rules.types.title"),
      status: tokens.length === 0 ? "pass" : missing.length ? "fail" : "pass",
      details: tokens.length === 0 ? [m("rules.noVars")] : missing.length ? [m("rules.types.missing", { names: missing })] : [],
    });
  }

  // 3) طول كل متغير
  const validLength = (l: number | null): l is number => l !== null && Number.isInteger(l) && l >= 1 && l <= VARIABLE_LENGTH_CEILING;
  const lengthsKnown = specs.every((s) => validLength(s.length));
  {
    const missing = names.filter((_, i) => specs[i].length === null);
    const invalid = names.filter((_, i) => specs[i].length !== null && !validLength(specs[i].length));
    const details: Msg[] = [];
    if (tokens.length === 0) details.push(m("rules.noVars"));
    if (missing.length) details.push(m("rules.lengths.missing", { names: missing }));
    if (invalid.length) details.push(m("rules.lengths.invalid", { max: VARIABLE_LENGTH_CEILING, names: invalid }));
    rules.push({
      id: "lengths",
      number: 3,
      title: m("rules.lengths.title"),
      status: missing.length || invalid.length ? "fail" : "pass",
      details,
    });
  }

  // الحسابات: النص الثابت = النص بدون المتغيرات
  const staticLength = charCount(trimmed.replace(TOKEN_RE, ""));
  const variablesLength = lengthsKnown ? specs.reduce((sum, s) => sum + (s.length ?? 0), 0) : null;
  const variableRatio = variablesLength === null ? null : staticLength > 0 ? variablesLength / staticLength : variablesLength > 0 ? 1 : 0;

  // 4) نسبة النص الثابت
  {
    let status: RuleStatus = "pass";
    const details: Msg[] = [];
    if (isService) {
      // الرسالة الخدمية معفاة من حد النسبة لكل الجهات
      details.push(m("rules.ratio.serviceExempt"));
    } else if (bodyEmpty) {
      status = "pending";
    } else if (tokens.length === 0) {
      details.push(m("rules.ratio.allStatic"));
    } else if (variableRatio === null) {
      status = "pending";
      details.push(m("rules.ratio.needLengths"));
    } else {
      details.push(
        m("rules.ratio.stats", { varPct: pct(variableRatio), staticLength, varLength: variablesLength ?? 0 }),
      );
      if (variableRatio > MAX_VARIABLE_RATIO + 1e-9) {
        status = "fail";
        details.push(m("rules.ratio.fix"));
      }
    }
    rules.push({ id: "ratio", number: 4, title: m("rules.ratio.title"), status, details });
  }

  // 5) طول المتغير الواحد
  {
    const tooLong = names.filter((_, i) => validLength(specs[i].length) && (specs[i].length as number) > MAX_VARIABLE_LENGTH);
    let status: RuleStatus = tokens.length === 0 ? "pass" : lengthsKnown ? "pass" : "pending";
    const details: Msg[] = tokens.length === 0 ? [m("rules.noVars")] : [];
    if (tooLong.length) {
      details.push(m("rules.maxLength.tooLong", { max: MAX_VARIABLE_LENGTH, names: tooLong }));
      status = "fail";
    } else if (status === "pending") {
      details.push(m("rules.maxLength.needLengths"));
    }
    rules.push({ id: "maxLength", number: 5, title: m("rules.maxLength.title", { max: MAX_VARIABLE_LENGTH }), status, details });
  }

  // 6) البداية والنهاية
  {
    const details: Msg[] = [];
    let status: RuleStatus = bodyEmpty ? "pending" : "pass";
    if (!bodyEmpty && tokens.length) {
      const lead = text.length - text.trimStart().length;
      if (tokens[0].start === lead) {
        status = "fail";
        details.push(m("rules.edges.start", { name: names[0] }));
      } else if (!hasWord(text.slice(0, tokens[0].start))) {
        // قبل المتغير نقطة أو رمز فقط: التفاف على الشرط
        status = "fail";
        details.push(m("rules.edges.startWord", { name: names[0] }));
      }
      // نهاية النص بمتغير مسموحة (تحديث 13 ديسمبر 2026)
    }
    rules.push({ id: "edges", number: 6, title: m("rules.edges.title"), status, details });
  }

  // 7) المتغيرات المتجاورة: يلزم حرف أو رقم بينها
  {
    const pairs: string[][] = [];
    for (let i = 0; i + 1 < tokens.length; i++) {
      const between = text.slice(tokens[i].end, tokens[i + 1].start);
      if (!/[\p{L}\p{N}]/u.test(between)) pairs.push([names[i], names[i + 1]]);
    }
    rules.push({
      id: "adjacent",
      number: 7,
      title: m("rules.adjacent.title"),
      status: pairs.length ? "fail" : "pass",
      details: pairs.length ? [m("rules.adjacent.pairs", { pairs })] : [],
    });
  }

  // 8) الروابط
  {
    const links = findLinks(text);
    const details: Msg[] = [];
    let status: RuleStatus = "pass";
    for (const l of links) {
      if (l.problem === "shortener") details.push(m("rules.links.shortener", { url: l.url, host: l.host }));
      else if (l.problem === "insecure") details.push(m("rules.links.insecure", { url: l.url, fixed: l.url.replace(/^http:\/\//i, "https://") }));
      else if (l.problem === "no-scheme") details.push(m("rules.links.noScheme", { url: l.url, fixed: `https://${l.url}` }));
    }
    if (details.length) status = "fail";
    const notes: Msg[] = [];
    for (const l of links) {
      if (l.problem === "variable-host") notes.push(m("rules.links.variableHost", { url: l.url }));
    }
    // متغير الرابط يجب أن يسبقه ملاصقاً له رابط https:// كامل (مزوّد الخدمة يرفض المتغير وحده)
    names.forEach((n, i) => {
      if (specs[i].type !== "URL") return;
      if (hasLinkPrefix(text.slice(0, tokens[i].start))) notes.push(m("rules.links.urlVar", { name: n }));
      else details.push(m("rules.links.urlVarPrefix", { name: n }));
    });
    if (details.length) status = "fail";
    else if (notes.length && status === "pass") status = "note";
    if (!links.length && !notes.length) details.push(m("rules.links.none"));
    rules.push({ id: "links", number: 8, title: m("rules.links.title"), status, details: [...details, ...notes] });
  }

  // 9) التبرع: أي ذكر للتبرع يلزم أن يكون نوع القالب إعلانياً
  if (input.senderType && input.senderType !== "Advertisement" && mentionsDonation(text)) {
    rules.push({
      id: "donation",
      number: 9,
      title: m("rules.donation.title"),
      status: "fail",
      details: [m("rules.donation.mustBeAd")],
    });
  }

  // 10) رسالة تحقق (OTP) فيها معلومات مالية: لا روابط
  if (isFinancialOtp(text) && (findLinks(text).length > 0 || specs.some((v) => v.type === "URL"))) {
    rules.push({
      id: "otp",
      number: 10,
      title: m("rules.otp.title"),
      status: "fail",
      details: [m("rules.otp.noLinks")],
    });
  }

  // 12) رسالة تحقق بالعربية والإنجليزية: العربية أولاً، وكل لغة في سطر مستقل
  const layout = isOtpMessage(text) ? otpLanguageLayout(text) : null;
  if (layout) {
    const ok = layout.arabicFirst && layout.ownLines;
    rules.push({
      id: "otpLanguages",
      number: 12,
      title: m("rules.otpLang.title"),
      status: ok ? "pass" : "fail",
      details: ok
        ? [m("rules.otpLang.ok")]
        : [...(layout.ownLines ? [] : [m("rules.otpLang.ownLines")]), ...(layout.arabicFirst ? [] : [m("rules.otpLang.arabicFirst")])],
    });
  }

  // 13) توعوي: اسم الشركة (Company Name) إلزامي في خانته تحت نص الرسالة، كما في STC.
  // يقارنه الذكاء الاصطناعي باسم Client للمرسل (السجل التجاري)
  if (input.senderType === "Awareness") {
    const name = (input.signature ?? "").trim();
    rules.push({
      id: "companyName",
      number: 13,
      title: m("rules.company.title"),
      status: name ? "pass" : "fail",
      details: [name ? m("rules.company.ok", { name }) : m("rules.company.missing")],
    });
  }

  // 11) خطاب التعهد عند استخدام استثناءات الجهات الحكومية
  if (exceptions.length) {
    rules.push({
      id: "pledge",
      number: 11,
      title: m("rules.pledge.title"),
      status: input.hasPledge ? "pass" : "fail",
      details: [
        m("rules.pledge.used", { list: exceptions.map((e) => EXCEPTIONS[e]) }),
        input.hasPledge ? m("rules.pledge.uploaded") : m("rules.pledge.missing"),
      ],
    });
  }

  const ok = rules.every((r) => r.status === "pass" || r.status === "note" || r.status === "exception");
  return {
    rules,
    stats: { variableCount: tokens.length, staticLength, variablesLength, variableRatio },
    exceptions,
    exempt,
    ok,
  };
}

// -----------------------------------------------------------------------------
// عدد أجزاء رسالة SMS
// -----------------------------------------------------------------------------

/** أحرف GSM 03.38 الأساسية (حرف واحد لكل منها). */
const GSM_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
/** أحرف GSM الإضافية: تُحسب حرفين لكل منها. */
const GSM_EXTENDED = new Set("^{}\[~]|€");

export type SmsEstimate = {
  /** GSM-7 للاتينية الأساسية، و UCS-2 لأي حرف آخر (العربية مثلاً) */
  encoding: "GSM" | "UCS2";
  /** وحدات الرسالة: أحرف GSM (الإضافية بحرفين) أو وحدات UTF-16 */
  units: number;
  parts: number;
  /** سعة الجزء: 160/153 لـ GSM و 70/67 لـ UCS-2 */
  perPart: number;
  /** أطوال كل المتغيرات معروفة (وإلا فالتقدير بنص المتغير نفسه) */
  complete: boolean;
};

/**
 * تقدير عدد أجزاء الرسالة كما تُرسل، والمتغيرات بأطوالها القصوى.
 * متغير من نوع «نص» قد يحمل أحرفاً عربية، فيُحسب الترميز UCS-2 احتياطاً.
 */
export function estimateSms(message: string, specs: VariableSpec[]): SmsEstimate {
  let complete = true;
  let mayBeUnicode = false;
  let i = 0;
  const filled = message.replace(TOKEN_RE, (token) => {
    const spec = specs[i++];
    // النص والقيمة المنسّقة قد تحمل حروفاً عربية، والإيموجي خارج GSM-7 دائماً
    if (spec?.type === "TEXT" || spec?.type === "FORMATTED" || spec?.type === "EMOJI") mayBeUnicode = true;
    if (!spec?.length) {
      complete = false;
      return token;
    }
    return "x".repeat(spec.length);
  });

  const chars = Array.from(filled);
  const gsm = !mayBeUnicode && chars.every((c) => GSM_BASIC.has(c) || GSM_EXTENDED.has(c));
  const units = gsm ? chars.reduce((n, c) => n + (GSM_EXTENDED.has(c) ? 2 : 1), 0) : filled.length;
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  const parts = units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / multi);
  return { encoding: gsm ? "GSM" : "UCS2", units, parts, perPart: parts > 1 ? multi : single, complete };
}
