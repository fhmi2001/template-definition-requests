import "server-only";
import { notFound, redirect } from "next/navigation";
import { db } from "@/server/db";
import { availableSenderSelect, findClientSender, senderVisibleTo } from "@/server/client-senders";
import { uuidSchema, keptDescriptionTemplateSchema, templateSchema } from "@/lib/validation";
import { AWARENESS, allowedSenderTypes, isTypeBlocked } from "@/lib/sender-types";
import type { MessageKey } from "@/i18n/translate";
import {
  comparableMessage,
  evaluateTemplate,
  messageSignature,
  normalizeTemplate,
  sanitizeSpecs,
  type Evaluation,
  type VariableSpec,
} from "@/lib/template-rules";
import type { ReviewStatus } from "@/generated/prisma/enums";
// Kept on its own line, apart from the shared import above, so upstream edits there merge cleanly
import { typeBlockReason } from "@/lib/sender-types";

export const requestPath = {
  sender: (id: string) => `/home?draft=${id}`,
  type: (id: string) => `/request/${id}/type`,
  template: (id: string) => `/request/${id}/template`,
  content: (id: string) => `/request/${id}/content`,
  summary: (id: string) => `/request/${id}/summary`,
  submitted: (id: string) => `/request/${id}/submitted`,
  pledgeTemplate: (id: string) => `/request/${id}/pledge-template`,
  attachment: (id: string, attachmentId: string) => `/request/${id}/attachments/${attachmentId}`,
};

/**
 * رابط مرحلة يُفتح من صفحة المراجعة: الحفظ يعيد العميل إليها مباشرة
 * بدل المرور بالمراحل التالية واحدة واحدة.
 */
export const fromReview = (href: string) => `${href}${href.includes("?") ? "&" : "?"}from=review`;
export const isFromReview = (value: unknown) => value === "review";

/** المراحل المكتملة بالترتيب (المرسل، النوع، بيانات القالب، النص، المراجعة) لروابط شريط المراحل. */
export function stepsDone(draft: {
  senderId: string | null;
  senderType: string | null;
  awarenessClientName: string | null;
  templateName: string | null;
  templateDescription: string | null;
  content: string | null;
}) {
  const sender = !!draft.senderId;
  const type = !!draft.senderType;
  const template = !!draft.templateName && !!draft.templateDescription;
  const content = !!draft.content?.trim();
  return [sender, type, template, content, sender && type && template && content];
}

/**
 * يحذف طلبات هذا المستخدم غير المكتملة، عدا ما حفظه بـ«حفظ والعودة لاحقاً».
 * يُستدعى عند بدء طلب جديد وعند الدخول والخروج، فيبدأ العميل كل مرة من جديد.
 * المرفقات (خطاب التعهد) تُحذف معها (onDelete: Cascade).
 */
export async function purgeAbandonedDrafts(userId: string, exceptId?: string) {
  await db.templateRequest.deleteMany({
    where: { userId, status: "DRAFT", keepDraft: false, ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
}

/** وضع النيابة: مسودات هذا المشرف غير المكتملة لهذا العميل (بديل purgeAbandonedDrafts). */
export async function purgeBehalfDrafts(adminId: string, clientId: string) {
  await db.templateRequest.deleteMany({ where: { clientId, createdByAdminId: adminId, status: "DRAFT", keepDraft: false } });
}

export type DuplicateRequest = {
  id: string;
  referenceNo: number | null;
  authorityRef: string | null;
  reviewStatus: ReviewStatus | null;
  submittedAt: Date | null;
  templateName: string | null;
  senderName: string;
  senderType: string | null;
  /** الرسالة كما أُرسلت (النص + سطر Client Name) */
  message: string;
};

/**
 * The only duplicate that is refused: another submitted request of the same sender name, not rejected,
 * with the same template name AND the same text (STC's own rule: «same name and content already exists»).
 * The same name with another text, or the same text under another name, is allowed. The sender type and the
 * Awareness company name do not matter: neither is part of the name or the text. Returns the newest match.
 */
export async function findDuplicateRequest(
  draft: { id: string; senderName: string; templateName: string | null; content: string | null },
  preloaded?: DuplicateCandidate[],
): Promise<DuplicateRequest | null> {
  const key = duplicateKey(draft);
  if (!key) return null;
  const candidates = preloaded ?? (await loadDuplicateCandidates(draft.senderName));
  const found = candidates.find((c) => c.id !== draft.id && duplicateKey(c) === key);
  if (!found) return null;
  const { awarenessClientName, content, ...rest } = found;
  return { ...rest, message: comparableMessage(content ?? "", messageSignature(found.senderType, awarenessClientName)) };
}

export type DuplicateCandidate = Awaited<ReturnType<typeof loadDuplicateCandidates>>[number];

/** Template names compare without case or extra spaces: «OTP  Login» and «otp login» are the same name. */
export const templateNameKey = (name: string | null | undefined) => (name ?? "").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Name and text together, as compared by the duplicate check; null while either is still empty. */
export function duplicateKey(r: { templateName: string | null; content: string | null }): string | null {
  const name = templateNameKey(r.templateName);
  const text = comparableMessage(r.content ?? "", null);
  return name && text ? `${name}\u0000${text}` : null;
}

/** طلبات اسم المرسل المقدَّمة وغير المرفوضة (بأي نوع): تُجلب مرة واحدة وتُعاد مقارنتها في الذاكرة (للرفع الجماعي). */
export async function loadDuplicateCandidates(senderName: string) {
  return db.templateRequest.findMany({
    where: {
      status: "SUBMITTED",
      senderName: { equals: senderName, mode: "insensitive" },
      OR: [{ reviewStatus: null }, { reviewStatus: { not: "REJECTED" } }],
    },
    orderBy: { submittedAt: "desc" },
    select: {
      id: true,
      referenceNo: true,
      authorityRef: true,
      reviewStatus: true,
      submittedAt: true,
      templateName: true,
      senderName: true,
      senderType: true,
      awarenessClientName: true,
      content: true,
    },
  });
}

/** رقم الطلب كما يظهر للعميل: TDR-000123 */
export const referenceText = (n: number | null) => (n ? `TDR-${String(n).padStart(6, "0")}` : "—");

/** طلب يتبع هذا العميل فقط (لا نثق بالمعرّف القادم من الرابط). */
export async function getOwnRequest(clientId: string, id: unknown) {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return null;
  return db.templateRequest.findFirst({ where: { id: parsed.data, clientId } });
}

/** مسودة تتبع هذا العميل. */
export async function getDraft(clientId: string, id: unknown) {
  const r = await getOwnRequest(clientId, id);
  return r?.status === "DRAFT" ? r : null;
}

/** المسودة مع اسم المرسل، بشرط أن يبقى المرسل مرتبطاً بالعميل وظاهراً له. */
const pledgeSelect = { id: true, fileName: true, size: true, mimeType: true, createdAt: true } as const;

/**
 * الطلب مع مرسله (بشروط ظهوره للعميل) وآخر خطاب تعهد في استعلام واحد،
 * بدل ثلاثة استعلامات متتالية (الطلب ثم المرسل ثم الخطاب). كل رحلة لقاعدة البيانات لها كلفة زمنية.
 */
async function loadRequestBundle(clientId: string, id: unknown) {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return null;
  const row = await db.templateRequest.findFirst({
    where: { id: parsed.data, clientId },
    include: {
      sender: { select: { ...availableSenderSelect, clientId: true, isActive: true, missingFromFile: true } },
      attachments: { where: { kind: "PLEDGE", mimeType: "application/pdf" }, orderBy: { createdAt: "desc" }, take: 1, select: pledgeSelect },
    },
  });
  if (!row) return null;
  const { sender: rawSender, attachments, ...request } = row;
  const visible = senderVisibleTo(rawSender, clientId);
  const sender = visible
    ? {
        id: visible.id,
        name: visible.name,
        clientName: visible.clientName,
        customerType: visible.customerType,
        senderTypes: visible.senderTypes,
        senderExpiryDate: visible.senderExpiryDate,
      }
    : null;
  return { request, sender, pledge: attachments[0] ?? null };
}

export async function getDraftWithSender(clientId: string, id: unknown) {
  const b = await loadRequestBundle(clientId, id);
  if (!b || b.request.status !== "DRAFT") return null;
  return { draft: b.request, sender: b.sender, pledge: b.pledge };
}

/** لصفحات المراحل: الطلب المقدَّم يذهب لصفحة التأكيد، وغير الموجود 404. */
export async function loadDraftForPage(clientId: string, id: unknown) {
  const b = await loadRequestBundle(clientId, id);
  if (!b) notFound();
  if (b.request.status !== "DRAFT") redirect(requestPath.submitted(b.request.id));
  return { draft: b.request, sender: b.sender, pledge: b.pledge };
}

export async function getPledge(requestId: string) {
  return db.requestAttachment.findFirst({
    where: { requestId, kind: "PLEDGE" },
    orderBy: { createdAt: "desc" },
    select: pledgeSelect,
  });
}

export const draftSpecs = (variables: unknown): VariableSpec[] => sanitizeSpecs(variables);

type Draft = NonNullable<Awaited<ReturnType<typeof getDraft>>>;
type Sender = NonNullable<Awaited<ReturnType<typeof findClientSender>>>;

/**
 * تحقق كامل من كل المراحل قبل التقديم (البيانات قد تتغير بعد حفظ كل مرحلة).
 * يعيد أول مرحلة فيها مشكلة لإرسال العميل إليها.
 */
export async function checkDraftComplete(
  draft: Draft,
  sender: Sender | null,
  /** خطاب التعهد إن كان محمّلاً مسبقاً مع الطلب (يوفّر استعلاماً) */
  pledge?: { id: string } | null,
  /** تعديل الإدارة دون تغيير الاسم أو النص أو المرسل: لا يُنشئ تكراراً جديداً، فلا يُرفض بسبب تكرار قديم */
  opts: { skipDuplicateCheck?: boolean; keptDescription?: boolean } = {},
): Promise<
  | { ok: true; evaluation: Evaluation }
  | { ok: false; step: "sender" | "type" | "template" | "content"; message: MessageKey; duplicate?: DuplicateRequest }
> {
  if (!sender) return { ok: false, step: "sender", message: "req.check.senderGone" };
  if (draft.senderType && isTypeBlocked(draft.senderType, sender.name)) {
    return { ok: false, step: "type", message: typeBlockReason(draft.senderType, sender.name) === "adOnly" ? "req.check.adOnly" : "req.check.adNameTooLong" };
  }
  if (!draft.senderType || !allowedSenderTypes(sender.name).includes(draft.senderType)) {
    return { ok: false, step: "type", message: "req.check.chooseType" };
  }
  // Awareness: the Company Name box under the message is required (STC asks for it in its own box)
  if (draft.senderType === AWARENESS && !(draft.awarenessClientName ?? "").trim()) {
    return { ok: false, step: "content", message: "req.check.companyName" };
  }
  if (!(opts.keptDescription ? keptDescriptionTemplateSchema : templateSchema).safeParse({ templateName: draft.templateName ?? "", templateDescription: draft.templateDescription ?? "" }).success) {
    return { ok: false, step: "template", message: "req.check.template" };
  }
  const normalized = normalizeTemplate(draft.content ?? "", draftSpecs(draft.variables));
  const evaluation = evaluateTemplate({
    text: normalized.text,
    signature: messageSignature(draft.senderType, draft.awarenessClientName),
    variables: normalized.specs,
    customerType: sender.customerType,
    senderType: draft.senderType,
    hasPledge: pledge !== undefined ? !!pledge : (await getPledge(draft.id))?.mimeType === "application/pdf",
  });
  if (!evaluation.ok) return { ok: false, step: "content", message: "req.check.content" };
  // طلب مقدَّم غير مرفوض لنفس اسم المرسل بنفس اسم القالب ونصه معاً: لا يُقدَّم مرة أخرى
  const duplicate = opts.skipDuplicateCheck ? null : await findDuplicateRequest(draft);
  if (duplicate) return { ok: false, step: "content", message: "req.check.duplicate", duplicate };
  return { ok: true, evaluation };
}
