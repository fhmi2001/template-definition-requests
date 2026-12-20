import "server-only";
import { randomUUID } from "node:crypto";
import { isBlockingFlag, runAiCheck } from "@/server/ai/check";
import { getAiSettings } from "@/server/ai/settings";
import { availableSendersForClient } from "@/server/client-senders";
import { findDuplicateName, findDuplicateRequest, loadDuplicateCandidates, loadNameCandidates, referenceText, templateNameKey, type DuplicateCandidate, type NameCandidate } from "@/server/requests";
import { reviewContent } from "@/lib/content-review";
import { AWARENESS, SENDER_TYPES, allowedSenderTypes, isTypeBlocked, AD_SENDER_NAME_MAX, ADVERTISEMENT } from "@/lib/sender-types";
import { awarenessClientNameSchema, senderNameKey, templateSchema } from "@/lib/validation";
import {
  TEMPLATE_MAX_LENGTH,
  charCount,
  cleanTemplateText,
  comparableMessage,
  evaluateTemplate,
  parseVariableType,
  VARIABLE_TYPES,
  findTokens,
  messageSignature,
  tokenText,
  sanitizeSpecs,
  type Evaluation,
} from "@/lib/template-rules";
import { IMPORT_MAX_VARIABLES, type Note, type RowInput, type RowResult } from "@/lib/request-import";
// Kept on its own line, apart from the shared import above, so upstream edits there merge cleanly
import { typeBlockReason } from "@/lib/sender-types";

type SenderRow = Awaited<ReturnType<typeof availableSendersForClient>>[number];
export type ImportContext = { client: { id: string; name: string }; senders: SenderRow[] };

export async function loadContext(client: { id: string; name: string }): Promise<ImportContext> {
  return { client, senders: await availableSendersForClient(client.id) };
}

const err = (k: string, p?: Note["p"]): Note => ({ level: "error", k, ...(p ? { p } : {}) });

/** مطابقة اسم المرسل: بلا اعتبار لحالة الأحرف، وإن انتهى بـ -AD فبدونه. */
export function matchSender(raw: string, senders: SenderRow[]): { sender: SenderRow; adSuffix: boolean } | null {
  const key = senderNameKey(raw);
  if (!key) return null;
  const exact = senders.find((s) => senderNameKey(s.name) === key);
  if (exact) return { sender: exact, adSuffix: false };
  if (/-ad$/.test(key)) {
    const base = key.replace(/-ad$/, "").trim();
    const hit = base ? senders.find((s) => senderNameKey(s.name) === base) : undefined;
    if (hit) return { sender: hit, adSuffix: true };
  }
  return null;
}

/** عناوين أقسام الشروط الفاشلة كملاحظات: عنوان الشرط ثم تفاصيله. */
function ruleNotes(e: Evaluation): Note[] {
  const out: Note[] = [];
  for (const r of e.rules) {
    if (r.status !== "fail" && r.status !== "pending") continue;
    if (r.id === "pledge") continue; // الخطاب يُعالج بملاحظة مستقلة
    out.push({ level: "error", k: r.title.k, ...(r.title.p ? { p: r.title.p } : {}) });
    for (const d of r.details) out.push({ level: "error", k: d.k, ...(d.p ? { p: d.p } : {}), sub: true });
  }
  return out;
}

/**
 * يستبدل اسم كل متغير في النص بـ #VarN# (رقم عموده). المطابقة تامة حرفياً (حالة الأحرف والأقواس وكل ما في الاسم)،
 * ويجوز أن يرد الاسم داخل كلمة أخرى. الأطول أولاً حتى لا يلتهم اسم قصير جزءاً من اسم أطول. يعيد عدد مرات ورود كل اسم.
 */
function substituteNames(text: string, names: { n: number; name: string }[]): { text: string; counts: Map<number, number> } {
  const mark = (n: number) => `\uE000${String.fromCharCode(0xe100 + n)}\uE001`;
  const counts = new Map<number, number>();
  let out = text;
  for (const { n, name } of [...names].sort((x, y) => y.name.length - x.name.length)) {
    const parts = out.split(name);
    counts.set(n, parts.length - 1);
    out = parts.join(mark(n));
  }
  return { text: out.replace(/\uE000([\uE100-\uE1FF])\uE001/g, (_, c: string) => tokenText(c.charCodeAt(0) - 0xe100)), counts };
}

type Prepared = {
  input: RowInput;
  notes: Note[];
  sender?: SenderRow;
  senderType?: string;
  awareness: string | null;
  templateName: string;
  templateDescription: string;
  text: string;
  specs: ReturnType<typeof sanitizeSpecs>;
  evaluation?: Evaluation;
  needsPledge: boolean;
  needsName: boolean;
  varNames: string[];
};

/** الفحوص التي لا تحتاج قاعدة البيانات ولا الذكاء الاصطناعي: بنفس ترتيب مراحل المنصة. */
function prepare(ctx: ImportContext, input: RowInput): Prepared {
  const notes: Note[] = [];
  const p: Prepared = { input, notes, awareness: null, templateName: "", templateDescription: "", text: "", specs: [], needsPledge: false, needsName: false, varNames: [] };

  // 1) اسم المرسل
  let adSuffix = false;
  if (!input.senderName) notes.push(err("ri.err.senderMissing"));
  else {
    const m = matchSender(input.senderName, ctx.senders);
    if (!m) notes.push(err("ri.err.senderNotFound", { name: input.senderName }));
    else {
      p.sender = m.sender;
      adSuffix = m.adSuffix;
      if (adSuffix) notes.push({ level: "info", k: "ri.note.adSuffix", p: { name: m.sender.name } });
    }
  }

  // 2) نوع المرسل
  if (p.sender) {
    const raw = input.senderType.replace(/\s+/g, "");
    const found = SENDER_TYPES.find((t) => t.toLowerCase() === raw.toLowerCase());
    const type = found ?? (!raw && adSuffix ? ADVERTISEMENT : undefined);
    if (!raw && !type) notes.push(err("ri.err.typeMissing"));
    else if (!type) notes.push(err("ri.err.typeInvalid", { value: input.senderType }));
    else if (typeBlockReason(type, p.sender.name) === "adOnly") notes.push(err("req.f.adOnly", { name: p.sender.name }));
    else if (isTypeBlocked(type, p.sender.name)) notes.push(err("req.f.adNameTooLong", { max: AD_SENDER_NAME_MAX }));
    else if (!allowedSenderTypes(p.sender.name).includes(type)) notes.push(err("req.f.typeUnavailable"));
    else {
      p.senderType = type;
      if (!raw && adSuffix) notes.push({ level: "info", k: "ri.note.typeFromAd" });
    }
  }
  // Awareness: «Company Name (Awareness)» is required (STC's own box under the message); the AI compares it with the sender's Client
  if (p.senderType === AWARENESS) {
    const a = awarenessClientNameSchema.safeParse(input.awarenessClientName ?? "");
    if (!(input.awarenessClientName ?? "").trim()) notes.push(err("ri.err.companyName"));
    else if (a.success) p.awareness = a.data;
    else notes.push(err(a.error.issues[0].message));
  }

  // 3) اسم القالب ووصفه
  const t = templateSchema.safeParse({ templateName: input.templateName, templateDescription: input.templateDescription });
  if (t.success) {
    p.templateName = t.data.templateName;
    p.templateDescription = t.data.templateDescription;
  } else {
    for (const i of t.error.issues) notes.push(err(i.message));
  }

  // 4) نص القالب ومتغيراته: لكل متغير اسم ونوع وطول أقصى (كلها إلزامية)، والاسم يُستبدل في النص بـ #VarN# بعد الرفع
  const raw = cleanTemplateText(input.message);
  if (!raw.trim()) notes.push(err("ri.err.messageEmpty"));
  else if (charCount(raw) > TEMPLATE_MAX_LENGTH) notes.push(err("req.err.contentTooLong", { max: TEMPLATE_MAX_LENGTH }));
  else {
    const declared: { n: number; name: string; type: string; length: number | null }[] = [];
    let varsOk = true;
    input.vars.forEach((v, i) => {
      const n = i + 1;
      if (!v.name && !v.type && !v.length) return;
      // «TEXT & NUMBER» (وكل صيغه: Text and Number، Text&Numbers) هو ALPHANUMERIC، والاسم القديم يبقى مقبولاً
      const type = parseVariableType(v.type);
      const length = v.length.trim() === "" ? null : Number(v.length.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
      if (!v.name) (notes.push(err("ri.err.varNameMissing", { n })), (varsOk = false));
      if (!v.type) (notes.push(err("ri.err.varTypeMissing", { n })), (varsOk = false));
      else if (!VARIABLE_TYPES.some((t) => t.value === type)) (notes.push(err("ri.err.varType", { n, value: v.type })), (varsOk = false));
      if (!v.length) (notes.push(err("ri.err.varLengthMissing", { n })), (varsOk = false));
      else if (length === null || !Number.isInteger(length) || length < 1) (notes.push(err("ri.err.varLength", { n, value: v.length })), (varsOk = false));
      declared.push({ n, name: v.name, type, length });
    });
    const names = declared.filter((d) => d.name);
    const dup = names.find((d, i) => names.findIndex((x) => x.name === d.name) !== i);
    if (dup) (notes.push(err("ri.err.varDup", { name: dup.name })), (varsOk = false));

    const sub = substituteNames(raw, names);
    const replaced = sub.text;
    // الاسم في Var Name يجب أن يرد في النص مرة واحدة بالضبط
    for (const d of names) {
      const c = sub.counts.get(d.n) ?? 0;
      if (c === 0) (notes.push(err("ri.err.varNotInText", { name: d.name })), (varsOk = false));
      else if (c > 1) (notes.push(err("ri.err.varRepeated", { name: d.name, n: c })), (varsOk = false));
    }
    const tokens = findTokens(replaced);
    const highest = Math.max(0, ...tokens.map((x) => x.number));
    if (highest > IMPORT_MAX_VARIABLES || tokens.length > IMPORT_MAX_VARIABLES) {
      notes.push(err("ri.err.tooManyVars", { max: IMPORT_MAX_VARIABLES }));
    } else if (varsOk) {
      const used = new Set(tokens.map((x) => x.number));
      const missing = [...used].filter((n) => !declared.some((d) => d.n === n && d.name));
      if (missing.length) {
        for (const n of missing) notes.push(err("ri.err.varNotDeclared", { n }));
      } else {
        // كل موضع للمتغير في النص يُحسب متغيراً مستقلاً (كما في المنصة) بنفس نوع المتغير وطوله
        const specs = sanitizeSpecs(tokens.map((tk) => declared.find((d) => d.n === tk.number) ?? { type: null, length: null }));
        let text = "";
        let last = 0;
        tokens.forEach((tk, idx) => {
          text += replaced.slice(last, tk.start) + tokenText(idx + 1);
          last = tk.end;
        });
        text += replaced.slice(last);
        const norm = { text, specs };
        p.varNames = tokens.map((tk) => declared.find((d) => d.n === tk.number)?.name ?? "");
        p.text = norm.text;
        p.specs = norm.specs;
      }
    }
  }

  // 5) الشروط (بنفس محرك المنصة): الاستثناء يتطلب خطاب التعهد
  if (p.sender && p.senderType && p.text && !p.needsName) {
    const base = {
      text: p.text,
      signature: messageSignature(p.senderType, p.awareness),
      variables: p.specs,
      customerType: p.sender.customerType,
      senderType: p.senderType,
    };
    const e0 = evaluateTemplate({ ...base, hasPledge: false });
    if (e0.ok) p.evaluation = e0;
    else if (e0.exempt) {
      const e1 = evaluateTemplate({ ...base, hasPledge: true });
      if (e1.ok) {
        p.evaluation = e1;
        p.needsPledge = true;
      } else notes.push(...ruleNotes(e1));
    } else notes.push(...ruleNotes(e0));
  }
  if (p.needsPledge && p.evaluation) {
    notes.push({ level: "warning", k: "ri.note.needsPledge", p: { list: p.evaluation.exceptions.map((e) => `exception.${e}`) } });
  }
  return p;
}

/** الفحوص التي تحتاج قاعدة البيانات والذكاء الاصطناعي. */
async function finish(p: Prepared, cache: Map<string, Promise<DuplicateCandidate[]>>, names: Map<string, Promise<NameCandidate[]>>) {
  if (p.notes.some((n) => n.level === "error") || !p.sender || !p.senderType || !p.evaluation) return;
  // اسم القالب لا يتكرر على مستوى اسم المرسل
  const nameKey = p.sender.name.toLowerCase();
  if (!names.has(nameKey)) names.set(nameKey, loadNameCandidates(p.sender.name));
  const dupName = await findDuplicateName({ id: "", senderName: p.sender.name, templateName: p.templateName }, await names.get(nameKey)!);
  if (dupName) {
    p.notes.push(err("ri.err.dupName", { ref: referenceText(dupName.referenceNo), status: dupName.reviewStatus ? `rv.${dupName.reviewStatus}` : "—" }));
    return;
  }
  const draft = {
    id: randomUUID(),
    senderName: p.sender.name,
    senderType: p.senderType,
    awarenessClientName: p.awareness,
    content: p.text,
  };
  const key = `${draft.senderName}\u0000${draft.senderType}`;
  if (!cache.has(key)) cache.set(key, loadDuplicateCandidates(draft.senderName, draft.senderType));
  const dup = await findDuplicateRequest(draft, await cache.get(key)!);
  if (dup) {
    p.notes.push(
      err("ri.err.dupDb", { ref: referenceText(dup.referenceNo), status: dup.reviewStatus ? `rv.${dup.reviewStatus}` : "—" }),
    );
    return;
  }
  const findings = reviewContent(p.text, p.senderType);
  if (findings.length) {
    p.notes.push({ level: "warning", k: "req.review.intro" });
    for (const f of findings) p.notes.push({ level: "warning", k: `req.review.${f}`, sub: true });
  }
}

/**
 * يفحص صفوف الملف بنفس شروط المنصة (المرسل، النوع، القالب، الشروط، التكرار، فحص الذكاء الاصطناعي).
 * التكرار داخل الملف: يُقبل أول صف ويُرفض ما يطابقه بعده.
 */
export async function validateRows(ctx: ImportContext, inputs: RowInput[]): Promise<RowResult[]> {
  const prepared = inputs.map((i) => prepare(ctx, i));

  const seen = new Map<string, number>();
  for (const p of prepared) {
    if (p.notes.some((n) => n.level === "error") || !p.sender || !p.senderType || p.needsName) continue;
    const key = `${p.sender.name}\u0000${p.senderType}\u0000${comparableMessage(p.text, messageSignature(p.senderType, p.awareness))}`;
    const first = seen.get(key);
    if (first !== undefined) p.notes.push(err("ri.err.dupInFile", { row: first }));
    else seen.set(key, p.input.row);
  }

  // نفس اسم القالب لنفس اسم المرسل داخل الملف: يُقبل أول صف فقط
  const seenNames = new Map<string, number>();
  for (const p of prepared) {
    if (p.notes.some((n) => n.level === "error") || !p.sender || !templateNameKey(p.templateName)) continue;
    const key = `${p.sender.name.toLowerCase()}\u0000${templateNameKey(p.templateName)}`;
    const first = seenNames.get(key);
    if (first !== undefined) p.notes.push(err("ri.err.dupNameInFile", { row: first }));
    else seenNames.set(key, p.input.row);
  }

  // قاعدة البيانات والذكاء الاصطناعي بالتوازي المحدود
  // طلبات كل مرسل تُجلب مرة واحدة فقط بدل مرة لكل صف
  const dupCache = new Map<string, Promise<DuplicateCandidate[]>>();
  const nameCache = new Map<string, Promise<NameCandidate[]>>();
  const queue = [...prepared];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) await finish(p, dupCache, nameCache);
  };
  await Promise.all(Array.from({ length: Math.min(10, queue.length) }, worker));

  return prepared.map((p): RowResult => {
    const failed = p.notes.some((n) => n.level === "error");
    return {
      input: p.input,
      verdict: failed ? "fail" : p.needsName ? "needsName" : p.needsPledge ? "needsPledge" : "pass",
      notes: p.notes,
      senderName: p.sender?.name,
      exceptions: failed ? undefined : p.evaluation?.exceptions,
      ...(!failed && !p.needsName && p.evaluation ? { aiPending: true } : {}),
      data:
        failed || !p.sender || !p.senderType
          ? undefined
          : {
              senderId: p.sender.id,
              senderType: p.senderType,
              awarenessClientName: p.awareness,
              templateName: p.templateName,
              templateDescription: p.templateDescription,
              content: p.text,
              variables: p.specs,
              varNames: p.varNames,
              customerType: p.sender.customerType,
            },
    };
  });
}


/** فحص الذكاء الاصطناعي لصف واحد (بنفس منطق المنصة): الإلزامي يُسقط الصف، والبقية ملاحظات. */
export async function runRowAi(ctx: ImportContext, row: RowResult, blocking: boolean): Promise<RowResult> {
  const d = row.data;
  const done: RowResult = { ...row, aiPending: false };
  if (!d || row.verdict === "fail" || row.verdict === "needsName") return done;
  // The official name is the sender's «Client» (commercial registration), else the account name
  const official = ctx.senders.find((s) => s.name.toLowerCase() === (row.senderName ?? "").toLowerCase())?.clientName || ctx.client.name;
  const ai = await runAiCheck({ text: d.content, senderType: d.senderType, requestId: null, clientName: official, senderName: row.senderName ?? null, companyName: d.awarenessClientName });
  if (!(ai.ran && !ai.error && ai.flags.length)) return done;
  const hard = ai.flags.filter((f) => isBlockingFlag(f, blocking));
  const level = hard.length ? "error" : "warning";
  const notes: Note[] = [{ level, k: hard.length ? "req.ai.introBlock" : "req.ai.intro" }];
  for (const f of ai.flags) notes.push({ level, k: `req.ai.${f}`, p: { name: official }, sub: true });
  const got: readonly string[] = ai.flags;
  if (got.includes("OTP_NO_AMOUNT") || got.includes("OTP_NO_BENEFICIARY")) notes.push({ level, k: "req.ai.PURCHASE_EXAMPLE", p: { name: ctx.client.name }, sub: true });
  return { ...done, verdict: hard.length ? "fail" : row.verdict, notes: [...row.notes, ...notes], ...(hard.length ? { data: undefined, exceptions: undefined } : {}) };
}

export const aiBlocking = async () => (await getAiSettings().catch(() => null))?.mode === "blocking";
