"use server";

import { runLogged } from "@/server/app-log";
import { isBlockingFlag, runAiCheck } from "@/server/ai/check";
import { getAiSettings } from "@/server/ai/settings";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { ActionState } from "@/lib/action-state";
import { fieldErrors, templateSchema, uuidSchema } from "@/lib/validation";
import { AD_SENDER_NAME_MAX, AWARENESS, allowedSenderTypes, isTypeBlocked } from "@/lib/sender-types";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/dal";
import { requestMeta } from "@/server/http-meta";
import { findClientSender } from "@/server/client-senders";
import {
  checkDraftComplete,
  findDuplicateName,
  findDuplicateRequest,
  referenceText,
  fromReview,
  getDraft,
  getDraftWithSender,
  getOwnRequest,
  isFromReview,
  purgeAbandonedDrafts,
  purgeBehalfDrafts,
  requestPath,
} from "@/server/requests";
import { reviewContent } from "@/lib/content-review";
import {
  TEMPLATE_MAX_LENGTH,
  pledgeApplies,
  charCount,
  cleanTemplateText,
  evaluateTemplate,
  messageSignature,
  normalizeTemplate,
  sanitizeSpecs,
  type VariableSpec,
} from "@/lib/template-rules";
import type { Prisma } from "@/generated/prisma/client";
import { getT } from "@/i18n/server";
import { msg } from "@/i18n/translate";
import { queueNotifications } from "@/server/email/outbox";
// Kept on its own line, apart from the shared import above, so upstream edits there merge cleanly
import { typeBlockReason } from "@/lib/sender-types";

/**
 * المرحلة 1: اختيار اسم مرسل واحد.
 * لا نثق بالمعرّف القادم من المتصفح: نتحقق في الخادم أنه يتبع عميل المستخدم.
 * تُنشأ مسودة الطلب هنا، أو تُحدَّث إن عاد العميل لتغيير اسم المرسل.
 */
async function chooseSenderActionImpl(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { userId, client, behalf } = await requireUser();
  const { t } = await getT();
  const raw = formData.getAll("senderId").map(String).filter(Boolean);

  if (raw.length === 0) return { error: t("req.err.chooseOne") };
  if (raw.length > 1) return { error: t("req.err.onlyOne") };

  const id = uuidSchema.safeParse(raw[0]);
  const sender = id.success ? await findClientSender(client.id, id.data) : null;
  if (!sender) {
    return { error: t("req.err.senderUnavailable") };
  }

  const draft = await getDraft(client.id, formData.get("draftId"));
  let draftId: string;
  if (draft) {
    draftId = draft.id;
    if (draft.senderId !== sender.id) {
      // اسم مرسل آخر: يبقى النوع المختار إن كان المرسل الجديد يتيحه، وإلا يُعاد اختياره
      const keepType = !!draft.senderType && allowedSenderTypes(sender.name).includes(draft.senderType);
      await db.templateRequest.update({
        where: { id: draft.id },
        data: keepType
          ? { senderId: sender.id, senderName: sender.name }
          : { senderId: sender.id, senderName: sender.name, senderType: null, awarenessClientName: null },
      });
    }
  } else {
    // طلب جديد: ما تركه العميل دون إكمال يُحذف (عدا ما حُفظ للعودة لاحقاً)
    // وضع النيابة: تُحذف مسودات المشرف نفسه لهذا العميل، ويُحفظ المشرف على المسودة
    if (behalf) await purgeBehalfDrafts(behalf.adminId, client.id);
    else if (userId) await purgeAbandonedDrafts(userId);
    const created = await db.templateRequest.create({
      data: { clientId: client.id, userId, senderId: sender.id, senderName: sender.name, createdByAdminId: behalf?.adminId ?? null },
      select: { id: true },
    });
    draftId = created.id;
  }
  // من صفحة المراجعة: العودة إليها مباشرة (وتُظهر النوع إن احتاج إعادة اختيار)
  redirect(draft && isFromReview(formData.get("from")) ? requestPath.summary(draftId) : requestPath.type(draftId));
}

/** «إعادة تعيين»: يلغي المسودة الحالية ويعيد العميل لبدء طلب جديد. لا يمس الطلبات المقدَّمة. */
async function cancelRequestActionImpl(draftId: string): Promise<void> {
  const { client } = await requireUser();
  const found = await getDraftWithSender(client.id, draftId);
  if (found) await db.templateRequest.deleteMany({ where: { id: found.draft.id, clientId: client.id, status: "DRAFT" } });
  redirect("/home");
}

/** المرحلة 2: نوع مرسل واحد (من أنواع المرسل المسجّلة). اسم الجهة في التوعوي يُكتب الآن في آخر نص الرسالة (20 ديسمبر 2026). */
async function saveSenderTypeActionImpl(draftId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { client } = await requireUser();
  const { t } = await getT();
  const found = await getDraftWithSender(client.id, draftId);
  if (!found) return { error: t("req.err.notFoundStart") };
  if (!found.sender) return { error: t("req.err.senderGone") };

  const types = formData.getAll("senderType").map(String).filter(Boolean);
  const values = { senderType: types[0] ?? "" };
  if (types.length === 0) return { fields: { senderType: t("req.f.chooseType") }, values };
  if (types.length > 1) return { fields: { senderType: t("req.f.oneType") }, values };
  if (isTypeBlocked(values.senderType, found.sender.name)) {
    const message = typeBlockReason(values.senderType, found.sender.name) === "adOnly" ? t("req.f.adOnly", { name: found.sender.name }) : t("req.f.adNameTooLong", { max: AD_SENDER_NAME_MAX });
    return { fields: { senderType: message }, values };
  }
  if (!allowedSenderTypes(found.sender.name).includes(values.senderType)) {
    return { fields: { senderType: t("req.f.typeUnavailable") }, values };
  }

  // No separate entity-name field any more: the platform no longer adds a name line for new requests
  await db.templateRequest.update({
    where: { id: found.draft.id },
    data: { senderType: values.senderType, awarenessClientName: null },
  });
  redirect(isFromReview(formData.get("from")) ? requestPath.summary(found.draft.id) : requestPath.template(found.draft.id));
}

/** المرحلة 3: اسم القالب ووصفه (إلزاميان). */
async function saveTemplateActionImpl(draftId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { client } = await requireUser();
  const { t } = await getT();
  const found = await getDraftWithSender(client.id, draftId);
  if (!found) return { error: t("req.err.notFoundStart") };
  if (!found.sender) return { error: t("req.err.senderGone") };
  if (!found.draft.senderType) redirect(requestPath.type(found.draft.id));

  const values = {
    templateName: String(formData.get("templateName") ?? ""),
    templateDescription: String(formData.get("templateDescription") ?? ""),
  };
  const parsed = templateSchema.safeParse(values);
  if (!parsed.success) return { fields: fieldErrors(parsed.error, t.x), values };
  // اسم القالب لا يتكرر على مستوى اسم المرسل (بين الطلبات المقدَّمة غير المرفوضة)
  const dupName = await findDuplicateName({ id: found.draft.id, senderName: found.draft.senderName, templateName: parsed.data.templateName });
  if (dupName) {
    return {
      fields: {
        templateName: t("v.templateName.duplicate", {
          ref: referenceText(dupName.referenceNo),
          status: dupName.reviewStatus ? t(`rv.${dupName.reviewStatus}`) : "—",
        }),
      },
      values,
    };
  }

  await db.templateRequest.update({ where: { id: found.draft.id }, data: parsed.data });
  redirect(isFromReview(formData.get("from")) ? requestPath.summary(found.draft.id) : requestPath.content(found.draft.id));
}

// -----------------------------------------------------------------------------
// المرحلة 4: نص القالب
// -----------------------------------------------------------------------------

function readContent(formData: FormData): { text: string; specs: VariableSpec[] } {
  let raw: unknown = [];
  try {
    raw = JSON.parse(String(formData.get("variables") ?? "[]"));
  } catch {
    raw = [];
  }
  return normalizeTemplate(cleanTemplateText(String(formData.get("content") ?? "")), sanitizeSpecs(raw));
}

async function loadContentDraft(draftId: string) {
  const { userId, client } = await requireUser();
  const found = await getDraftWithSender(client.id, draftId);
  return { userId, client, found };
}

/** يحفظ النص والمتغيرات كما هي (حتى لو لم تتحقق الشروط) حتى لا يضيع عمل العميل. */
async function storeContent(draftId: string, text: string, specs: VariableSpec[], customerType: string | null, exceptions: string[], companyName?: string | null) {
  await db.templateRequest.update({
    where: { id: draftId },
    data: {
      content: text,
      variables: specs as unknown as Prisma.InputJsonValue,
      customerType,
      exceptions,
      // Awareness: the Company Name box under the message (sent to STC in its own box)
      ...(companyName !== undefined ? { awarenessClientName: companyName } : {}),
    },
  });
}

/** The Company Name box of an Awareness message: one line, at most 255 characters; undefined for other types. */
function readCompanyName(formData: FormData, senderType: string | null): string | null | undefined {
  if (senderType !== AWARENESS) return undefined;
  const v = String(formData.get("companyName") ?? "").replace(/\s+/g, " ").trim().slice(0, 255);
  return v || null;
}

/** «التالي»: يُحفظ النص، ولا ينتقل للمراجعة إلا إذا تحققت كل الشروط. */
async function saveContentActionImpl(draftId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { client, found } = await loadContentDraft(draftId);
  const { t } = await getT();
  if (!found) return { error: t("req.err.notFoundOrSubmitted") };
  if (!found.sender) return { error: t("req.err.senderGone") };
  if (!found.draft.templateName || !found.draft.templateDescription) redirect(requestPath.template(found.draft.id));

  const { text, specs } = readContent(formData);
  const companyName = readCompanyName(formData, found.draft.senderType);
  const signatureName = companyName !== undefined ? companyName : found.draft.awarenessClientName;
  if (charCount(text) > TEMPLATE_MAX_LENGTH) return { error: t("req.err.contentTooLong", { max: TEMPLATE_MAX_LENGTH }) };
  const evaluation = evaluateTemplate({
    text,
    signature: messageSignature(found.draft.senderType, signatureName),
    variables: specs,
    customerType: found.sender.customerType,
    senderType: found.draft.senderType,
    hasPledge: !!found.pledge,
  });
  await storeContent(found.draft.id, text, specs, found.sender.customerType, evaluation.exceptions, companyName);
  if (!evaluation.ok) {
    const failed = evaluation.rules.filter((r) => r.status === "fail" || r.status === "pending").map((r) => msg(t, r.title));
    return { error: t("req.err.rulesFailed", { list: failed }) };
  }
  // فحص الذكاء الاصطناعي (إن فُعّل): رسائل التحقق والمعاملات المالية. في الوضع الإلزامي يمنع التقديم ولا يُتجاوز بالتأكيد
  const confirmed = formData.get("confirmReview") === "1";
  const ai = await runAiCheck({ text, senderType: found.draft.senderType, requestId: found.draft.id, clientName: found.sender.clientName || client.name, senderName: found.draft.senderName, companyName: signatureName });
  if (ai.ran && !ai.error && ai.flags.length) {
    const blocking = (await getAiSettings().catch(() => null))?.mode === "blocking";
    // إلزامي دائماً: اسم الجهة وغرض الرمز، ومبلغ العملية والمستفيد في رسالة التحقق المالية. اختياري: اختلاف الاسم. وضع «إلزامي» يمنع الترويجي بنوع غير إعلاني.
    const hard = ai.flags.filter((f) => isBlockingFlag(f, blocking));
    const label = (f: (typeof ai.flags)[number]) => t(`req.ai.${f}`, { name: found.sender!.clientName || client.name });
    const notes = ai.flags.map(label);
    const got: readonly string[] = ai.flags;
    if (got.includes("OTP_NO_AMOUNT") || got.includes("OTP_NO_BENEFICIARY")) notes.push(t("req.ai.PURCHASE_EXAMPLE", { name: client.name }));
    if (hard.length) {
      return { error: t("req.ai.introBlock"), tone: "error", warnings: notes };
    }
    if (!confirmed) {
      return { error: t("req.ai.intro"), tone: "warning", warnings: notes };
    }
  }
  // تحقق اختياري من المحتوى: يُعرض للعميل مرة، وله أن يؤكد المتابعة أو يعدّل
  if (!confirmed) {
    const findings = reviewContent(text, found.draft.senderType);
    if (findings.length) {
      return {
        error: t("req.review.intro"),
        tone: "warning",
        warnings: findings.map((f) => t(`req.review.${f}`)),
      };
    }
  }
  // فحص التكرار هنا أيضاً (لا في المراجعة فقط): يعرف العميل وهو يكتب النص أن طلباً مطابقاً قائم
  const duplicate = await findDuplicateRequest({ ...found.draft, content: text });
  if (duplicate) {
    return {
      error: t("req.err.duplicateAtNext", {
        ref: referenceText(duplicate.referenceNo),
        status: duplicate.reviewStatus ? t(`rv.${duplicate.reviewStatus}`) : "—",
      }),
      tone: "warning",
    };
  }
  redirect(requestPath.summary(found.draft.id));
}

/** «حفظ والعودة لاحقاً»: يُبقي المسودة فلا تُحذف عند بدء طلب جديد أو الدخول أو الخروج. */
async function keepDraftActionImpl(draftId: string): Promise<ActionState> {
  const { client } = await requireUser();
  const { t } = await getT();
  const draft = await getDraft(client.id, draftId);
  if (!draft) return { error: t("req.err.notFoundOrSubmitted") };
  await db.templateRequest.update({ where: { id: draft.id }, data: { keepDraft: true } });
  return { ok: true };
}

/** يحفظ النص دون اشتراط تحقق الشروط (الحفظ التلقائي، و«حفظ والعودة لاحقاً» قبل keepDraftAction). */
async function saveContentDraftActionImpl(draftId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { found } = await loadContentDraft(draftId);
  const { t } = await getT();
  if (!found) return { error: t("req.err.notFoundOrSubmitted") };
  if (!found.sender) return { error: t("req.err.senderGone") };

  const { text, specs } = readContent(formData);
  const companyName = readCompanyName(formData, found.draft.senderType);
  const signatureName = companyName !== undefined ? companyName : found.draft.awarenessClientName;
  if (charCount(text) > TEMPLATE_MAX_LENGTH) return { error: t("req.err.contentTooLong", { max: TEMPLATE_MAX_LENGTH }) };
  const evaluation = evaluateTemplate({
    text,
    signature: messageSignature(found.draft.senderType, signatureName),
    variables: specs,
    customerType: found.sender.customerType,
    senderType: found.draft.senderType,
    hasPledge: !!found.pledge,
  });
  await storeContent(found.draft.id, text, specs, found.sender.customerType, evaluation.exceptions, companyName);
  return { ok: true, message: t("req.ok.draftSaved") };
}

// -----------------------------------------------------------------------------
// خطاب التعهد
// -----------------------------------------------------------------------------

const PLEDGE_MAX_BYTES = 4 * 1024 * 1024;

/** نحدد نوع الملف من محتواه لا من اسمه. */
function sniffPledge(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

async function uploadPledgeActionImpl(draftId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { userId, found } = await loadContentDraft(draftId);
  const { t } = await getT();
  if (!found) return { error: t("req.err.notFoundOrSubmitted") };
  if (!pledgeApplies(found.draft.senderType, found.sender?.customerType)) return { error: t("req.err.pledgeNotAllowed") };

  const file = formData.get("pledge");
  if (!(file instanceof File) || file.size === 0) return { error: t("req.err.pledgeChoose") };
  if (file.size > PLEDGE_MAX_BYTES) return { error: t("req.err.pledgeSize") };
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniffPledge(buf);
  if (!kind) return { error: t("req.err.pledgeType") };

  const base = file.name.replace(/[\\/\r\n"]/g, "_").replace(/\.[^.]*$/, "").slice(0, 200) || "pledge";
  await db.$transaction([
    db.requestAttachment.deleteMany({ where: { requestId: found.draft.id, kind: "PLEDGE" } }),
    db.requestAttachment.create({
      data: {
        requestId: found.draft.id,
        kind: "PLEDGE",
        fileName: `${base}.${kind.ext}`,
        mimeType: kind.mime,
        size: buf.length,
        sha256: createHash("sha256").update(buf).digest("hex"),
        data: new Uint8Array(buf),
        uploadedById: userId,
      },
    }),
  ]);
  revalidatePath(requestPath.content(found.draft.id));
  return { ok: true, message: t("req.ok.pledgeUploaded") };
}

async function removePledgeActionImpl(draftId: string, _prev: ActionState): Promise<ActionState> {
  const { found } = await loadContentDraft(draftId);
  const { t } = await getT();
  if (!found) return { error: t("req.err.notFoundOrSubmitted") };
  await db.requestAttachment.deleteMany({ where: { requestId: found.draft.id, kind: "PLEDGE" } });
  revalidatePath(requestPath.content(found.draft.id));
  return { ok: true, message: t("req.ok.pledgeRemoved") };
}

// -----------------------------------------------------------------------------
// التقديم
// -----------------------------------------------------------------------------

/** تقديم الطلب بعد إعادة التحقق من كل المراحل في الخادم. */
async function submitRequestActionImpl(draftId: string, _prev: ActionState): Promise<ActionState> {
  const { userId, client, behalf } = await requireUser();
  // وضع النيابة: بريد الاستلام اختياري (اختاره المشرف عند البدء)
  const silent = !!behalf && !behalf.sendEmail;
  const { t, locale } = await getT();
  const found = await getDraftWithSender(client.id, draftId);
  if (!found) {
    const any = await getOwnRequest(client.id, draftId);
    if (any?.status === "SUBMITTED") redirect(requestPath.submitted(any.id));
    return { error: t("req.err.notFound") };
  }

  const check = await checkDraftComplete(found.draft, found.sender, found.pledge);
  if (!check.ok) return { error: t("req.err.submitCheck", { message: t(check.message) }), values: { step: fromReview(requestPath[check.step](found.draft.id)) } };

  // التقديم يجعل الطلب «مستلم» ويُسجَّل ذلك في سجل الحالة، ثم يُرسل بريد الاستلام بعد الرد
  const changeId = await db.$transaction(async (tx) => {
    const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('template_request_ref_seq') AS n`;
    const now = new Date();
    const res = await tx.templateRequest.updateMany({
      where: { id: found.draft.id, clientId: client.id, status: "DRAFT" },
      data: {
        status: "SUBMITTED",
        submittedAt: now,
        referenceNo: Number(n),
        customerType: found.sender?.customerType ?? null,
        exceptions: check.evaluation.exceptions,
        userId,
        // وضع النيابة: لغة رسائل العميل وبريد الإشعارات كما حددهما المشرف، والمشرف يُحفظ داخلياً فقط
        locale: behalf?.locale ?? locale,
        reviewStatus: "RECEIVED",
        ...(behalf ? { notifyEmail: behalf.notifyEmail, createdByAdminId: behalf.adminId } : {}),
      },
    });
    if (res.count !== 1) return null;
    const change = await tx.requestStatusChange.create({
      data: {
        requestId: found.draft.id,
        fromStatus: null,
        toStatus: "RECEIVED",
        createdAt: now,
        ...(silent ? { emailStatus: "SKIPPED" as const, emailError: "admin-upload-silent" } : {}),
      },
      select: { id: true },
    });
    return change.id;
  });
  if (!changeId) return { error: t("req.err.submitFailed") };
  if (behalf) {
    await audit({
      adminId: behalf.adminId,
      action: "request_upload.submit",
      entityType: "template_request",
      entityId: found.draft.id,
      metadata: { source: "manual", clientId: client.id, notifyEmail: behalf.notifyEmail, sendEmail: behalf.sendEmail },
    });
  }
  if (!silent) after(() => queueNotifications([changeId]));
  redirect(requestPath.submitted(found.draft.id));
}

// ── سجل التشغيل: كل إجراء يُنفَّذ عبر runLogged فيُسجَّل ما حدث (نجاح، رفض، تحويل، خطأ) دون تغيير سلوكه ──
// -----------------------------------------------------------------------------
// حذف طلب مقدَّم (من «طلباتي»)
// -----------------------------------------------------------------------------

/**
 * يحذف العميل طلباً مقدَّماً ما دام في حالة «مستلم» فقط. الشرط يُفحص داخل الحذف نفسه
 * (لا قراءة ثم حذف)، فإن غيّر الفريق الحالة في اللحظة نفسها لا يُحذف شيء.
 * يُحذف معه سجل الحالات والمرفقات (cascade)، وتبقى لقطة منه في audit_logs للتتبّع.
 */
async function deleteSubmittedRequestActionImpl(requestId: string, _prev: ActionState): Promise<ActionState> {
  const { userId, client, behalf } = await requireUser();
  const { t } = await getT();
  const id = uuidSchema.safeParse(requestId);
  if (!id.success) return { error: t("my.del.err.notFound") };

  const where = { id: id.data, clientId: client.id, status: "SUBMITTED" as const, reviewStatus: "RECEIVED" as const };
  const target = await db.templateRequest.findFirst({
    where,
    select: { id: true, referenceNo: true, senderName: true, senderType: true, templateName: true, submittedAt: true },
  });
  if (!target) return { error: t("my.del.err.notAllowed"), tone: "warning" };

  const res = await db.templateRequest.deleteMany({ where });
  if (res.count !== 1) return { error: t("my.del.err.notAllowed"), tone: "warning" };

  await audit({
    adminId: behalf?.adminId ?? null,
    action: "request.client_delete",
    entityType: "template_request",
    entityId: target.id,
    metadata: {
      referenceNo: target.referenceNo,
      senderName: target.senderName,
      senderType: target.senderType,
      templateName: target.templateName,
      submittedAt: target.submittedAt?.toISOString() ?? null,
      clientId: client.id,
      userId: userId || null,
      ...(behalf ? { behalf: true } : {}),
    },
    ip: (await requestMeta()).ip ?? undefined,
  });
  revalidatePath("/requests");
  return { ok: true, message: t("my.del.ok", { ref: referenceText(target.referenceNo) }) };
}

export async function chooseSenderAction(...args: Parameters<typeof chooseSenderActionImpl>): Promise<Awaited<ReturnType<typeof chooseSenderActionImpl>>> {
  return runLogged("request.chooseSender", args, () => chooseSenderActionImpl(...args));
}
export async function cancelRequestAction(...args: Parameters<typeof cancelRequestActionImpl>): Promise<Awaited<ReturnType<typeof cancelRequestActionImpl>>> {
  return runLogged("request.cancelRequest", args, () => cancelRequestActionImpl(...args));
}
export async function saveSenderTypeAction(...args: Parameters<typeof saveSenderTypeActionImpl>): Promise<Awaited<ReturnType<typeof saveSenderTypeActionImpl>>> {
  return runLogged("request.saveSenderType", args, () => saveSenderTypeActionImpl(...args));
}
export async function saveTemplateAction(...args: Parameters<typeof saveTemplateActionImpl>): Promise<Awaited<ReturnType<typeof saveTemplateActionImpl>>> {
  return runLogged("request.saveTemplate", args, () => saveTemplateActionImpl(...args));
}
export async function saveContentAction(...args: Parameters<typeof saveContentActionImpl>): Promise<Awaited<ReturnType<typeof saveContentActionImpl>>> {
  return runLogged("request.saveContent", args, () => saveContentActionImpl(...args));
}
export async function keepDraftAction(...args: Parameters<typeof keepDraftActionImpl>): Promise<Awaited<ReturnType<typeof keepDraftActionImpl>>> {
  return runLogged("request.keepDraft", args, () => keepDraftActionImpl(...args));
}
export async function saveContentDraftAction(...args: Parameters<typeof saveContentDraftActionImpl>): Promise<Awaited<ReturnType<typeof saveContentDraftActionImpl>>> {
  return runLogged("request.saveContentDraft", args, () => saveContentDraftActionImpl(...args), { quiet: true });
}
export async function uploadPledgeAction(...args: Parameters<typeof uploadPledgeActionImpl>): Promise<Awaited<ReturnType<typeof uploadPledgeActionImpl>>> {
  return runLogged("request.uploadPledge", args, () => uploadPledgeActionImpl(...args));
}
export async function removePledgeAction(...args: Parameters<typeof removePledgeActionImpl>): Promise<Awaited<ReturnType<typeof removePledgeActionImpl>>> {
  return runLogged("request.removePledge", args, () => removePledgeActionImpl(...args));
}
export async function submitRequestAction(...args: Parameters<typeof submitRequestActionImpl>): Promise<Awaited<ReturnType<typeof submitRequestActionImpl>>> {
  return runLogged("request.submitRequest", args, () => submitRequestActionImpl(...args));
}
export async function deleteSubmittedRequestAction(...args: Parameters<typeof deleteSubmittedRequestActionImpl>): Promise<Awaited<ReturnType<typeof deleteSubmittedRequestActionImpl>>> {
  return runLogged("request.deleteSubmitted", args, () => deleteSubmittedRequestActionImpl(...args));
}
