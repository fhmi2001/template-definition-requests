import "server-only";
import { randomUUID } from "node:crypto";
import { runAiCheck } from "@/server/ai/check";
import { getAiSettings } from "@/server/ai/settings";
import { availableSendersForClient } from "@/server/client-senders";
import { findDuplicateRequest, referenceText } from "@/server/requests";
import { reviewContent } from "@/lib/content-review";
import { AWARENESS, SENDER_TYPES, allowedSenderTypes, isTypeBlocked, AD_SENDER_NAME_MAX, ADVERTISEMENT } from "@/lib/sender-types";
import { awarenessClientNameSchema, senderNameKey, templateSchema } from "@/lib/validation";
import {
  TEMPLATE_MAX_LENGTH,
  charCount,
  cleanTemplateText,
  comparableMessage,
  composeMessage,
  evaluateTemplate,
  findTokens,
  messageSignature,
  normalizeTemplate,
  sanitizeSpecs,
  type Evaluation,
} from "@/lib/template-rules";
import { IMPORT_MAX_VARIABLES, type Note, type RowInput, type RowResult } from "@/lib/request-import";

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
};

/** الفحوص التي لا تحتاج قاعدة البيانات ولا الذكاء الاصطناعي: بنفس ترتيب مراحل المنصة. */
function prepare(ctx: ImportContext, input: RowInput): Prepared {
  const notes: Note[] = [];
  const p: Prepared = { input, notes, awareness: null, templateName: "", templateDescription: "", text: "", specs: [], needsPledge: false };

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
    else if (isTypeBlocked(type, p.sender.name)) notes.push(err("req.f.adNameTooLong", { max: AD_SENDER_NAME_MAX }));
    else if (!allowedSenderTypes(p.sender.name).includes(type)) notes.push(err("req.f.typeUnavailable"));
    else {
      p.senderType = type;
      if (!raw && adSuffix) notes.push({ level: "info", k: "ri.note.typeFromAd" });
    }
  }
  if (p.senderType === AWARENESS) {
    const a = awarenessClientNameSchema.safeParse(input.awarenessClientName);
    if (a.success) p.awareness = a.data;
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

  // 4) نص القالب ومتغيراته
  const raw = cleanTemplateText(input.message);
  if (!raw.trim()) notes.push(err("ri.err.messageEmpty"));
  else if (charCount(raw) > TEMPLATE_MAX_LENGTH) notes.push(err("req.err.contentTooLong", { max: TEMPLATE_MAX_LENGTH }));
  else {
    const tokens = findTokens(raw);
    const highest = Math.max(0, ...tokens.map((x) => x.number));
    if (highest > IMPORT_MAX_VARIABLES || tokens.length > IMPORT_MAX_VARIABLES) {
      notes.push(err("ri.err.tooManyVars", { max: IMPORT_MAX_VARIABLES }));
    } else {
      const rawSpecs = input.vars.map((v, i) => {
        const type = v.type.toUpperCase().replace(/[\s_-]+/g, "");
        const length = v.length.trim() === "" ? null : Number(v.length.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
        return { n: i + 1, v, type, length };
      });
      const used = new Set(tokens.map((x) => x.number));
      for (const s of rawSpecs) {
        if (!used.has(s.n)) {
          if (s.v.type || s.v.length) notes.push({ level: "warning", k: "ri.warn.unusedVar", p: { n: s.n } });
          continue;
        }
        if (s.v.type && !["NUMBER", "TEXT", "ALPHANUMERIC", "URL"].includes(s.type)) notes.push(err("ri.err.varType", { n: s.n, value: s.v.type }));
        if (s.v.length && (s.length === null || !Number.isInteger(s.length) || s.length < 1)) notes.push(err("ri.err.varLength", { n: s.n, value: s.v.length }));
      }
      const specs = sanitizeSpecs(rawSpecs.map((s) => ({ type: s.type, length: s.length })));
      const norm = normalizeTemplate(raw, specs);
      p.text = norm.text;
      p.specs = norm.specs;
    }
  }

  // 5) الشروط (بنفس محرك المنصة): الاستثناء يتطلب خطاب التعهد
  if (p.sender && p.senderType && p.text) {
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
async function finish(ctx: ImportContext, p: Prepared, opts: { ai: boolean; blocking: boolean }) {
  if (p.notes.some((n) => n.level === "error") || !p.sender || !p.senderType || !p.evaluation) return;
  const draft = {
    id: randomUUID(),
    senderName: p.sender.name,
    senderType: p.senderType,
    awarenessClientName: p.awareness,
    content: p.text,
  };
  const dup = await findDuplicateRequest(draft);
  if (dup) {
    p.notes.push(
      err("ri.err.dupDb", { ref: referenceText(dup.referenceNo), status: dup.reviewStatus ? `rv.${dup.reviewStatus}` : "—" }),
    );
    return;
  }
  const message = composeMessage(p.text, messageSignature(p.senderType, p.awareness));
  if (opts.ai) {
    const ai = await runAiCheck({ text: message, senderType: p.senderType, requestId: null, clientName: ctx.client.name, senderName: p.sender.name });
    if (ai.ran && !ai.error && ai.flags.length) {
      const hard = ai.flags.filter((f) => f === "OTP_NO_ENTITY" || f === "OTP_NO_PURPOSE" || (opts.blocking && f === "PROMO_NOT_AD"));
      const level = hard.length ? "error" : "warning";
      p.notes.push({ level, k: hard.length ? "req.ai.introBlock" : "req.ai.intro" });
      for (const f of ai.flags) p.notes.push({ level, k: `req.ai.${f}`, p: { name: ctx.client.name }, sub: true });
      const got: readonly string[] = ai.flags;
      if (got.includes("OTP_NO_AMOUNT") || got.includes("OTP_NO_BENEFICIARY")) {
        p.notes.push({ level, k: "req.ai.PURCHASE_EXAMPLE", p: { name: ctx.client.name }, sub: true });
      }
    }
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
export async function validateRows(ctx: ImportContext, inputs: RowInput[], opts: { ai: boolean }): Promise<RowResult[]> {
  const blocking = opts.ai ? (await getAiSettings().catch(() => null))?.mode === "blocking" : false;
  const prepared = inputs.map((i) => prepare(ctx, i));

  const seen = new Map<string, number>();
  for (const p of prepared) {
    if (p.notes.some((n) => n.level === "error") || !p.sender || !p.senderType) continue;
    const key = `${p.sender.name}\u0000${p.senderType}\u0000${comparableMessage(p.text, messageSignature(p.senderType, p.awareness))}`;
    const first = seen.get(key);
    if (first !== undefined) p.notes.push(err("ri.err.dupInFile", { row: first }));
    else seen.set(key, p.input.row);
  }

  // قاعدة البيانات والذكاء الاصطناعي بالتوازي المحدود
  const queue = [...prepared];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) await finish(ctx, p, { ai: opts.ai, blocking });
  };
  await Promise.all(Array.from({ length: Math.min(10, queue.length) }, worker));

  return prepared.map((p): RowResult => {
    const failed = p.notes.some((n) => n.level === "error");
    return {
      input: p.input,
      verdict: failed ? "fail" : p.needsPledge ? "needsPledge" : "pass",
      notes: p.notes,
      senderName: p.sender?.name,
      exceptions: failed ? undefined : p.evaluation?.exceptions,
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
              customerType: p.sender.customerType,
            },
    };
  });
}

