"use server";

import { revalidatePath } from "next/cache";
import { runLogged } from "@/server/app-log";
import { requireAdmin } from "@/server/auth/dal";
import { requestMeta } from "@/server/http-meta";
import { db } from "@/server/db";
import { editReceivedRequest, type EditResult, type RequestEdit } from "@/server/request-edit";
import { buildWhere, parseFilters } from "@/server/admin-requests";
import { referenceText } from "@/server/requests";
import { getT } from "@/i18n/server";
import { uuidSchema } from "@/lib/validation";
import { MAX_VARIABLE_LENGTH, cleanTemplateText, isVariableType, normalizeTemplate, parseVariableTarget, sanitizeSpecs } from "@/lib/template-rules";
import type { ActionState } from "@/lib/action-state";
import type { Prisma } from "@/generated/prisma/client";
import type { MessageKey, T } from "@/i18n/translate";

/** Requests in one bulk edit. Higher than the status change's 100: an edit sends no email. */
const BULK_MAX = 500;

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").replace(/\r\n?/g, "\n").trim();

function explain(t: T, r: Extract<EditResult, { ok: false }>, clientName = "") {
  const base = t(r.message, r.params ?? {});
  if (r.flags?.length) return `${base} ${r.flags.map((f) => t(`req.ai.${f}` as MessageKey, { name: clientName })).join(" ")}`;
  return base;
}

/**
 * Bulk edit of Received requests: a prefix/suffix on the template name, one description, one sender name, one Customer Type,
 * a new type and/or length for some of the variables.
 * Empty fields change nothing. Each request is checked on its own; the result lists what failed and why.
 */
async function bulkEditRequestsActionImpl(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const edit: RequestEdit = {};
  const prefix = text(formData, "namePrefix");
  const suffix = text(formData, "nameSuffix");
  const description = text(formData, "templateDescription");
  const senderName = text(formData, "senderName");
  const customerType = text(formData, "customerType");
  if (prefix) edit.namePrefix = prefix;
  if (suffix) edit.nameSuffix = suffix;
  if (description) edit.templateDescription = description;
  if (senderName) edit.senderName = senderName;
  if (customerType) edit.customerType = customerType;
  const varTarget = text(formData, "varTarget");
  const varType = text(formData, "varType");
  const varLength = text(formData, "varLength");
  const values = { namePrefix: prefix, nameSuffix: suffix, templateDescription: description, senderName, customerType, varTarget, varType, varLength };
  // Which variables goes together with their new type, their new length, or both
  if (varTarget || varType || varLength) {
    const target = parseVariableTarget(varTarget);
    if (!target || (varType ? !isVariableType(varType) : !varLength)) return { error: t("rq.edit.err.varPair"), values };
    const length = Number(varLength);
    if (varLength && !(/^\d+$/.test(varLength) && length >= 1 && length <= MAX_VARIABLE_LENGTH)) return { error: t("rq.edit.err.varLengthRange", { max: MAX_VARIABLE_LENGTH }), values };
    edit.varChange = { target, patch: { ...(isVariableType(varType) ? { type: varType } : {}), ...(varLength ? { length } : {}) } };
  }
  if (!Object.keys(edit).length) return { error: t("rq.edit.err.nothing"), values };

  let where: Prisma.TemplateRequestWhereInput;
  if (formData.get("scope") === "all") {
    where = { ...(await buildWhere(parseFilters(Object.fromEntries(new URLSearchParams(String(formData.get("filters") ?? "")))))), reviewStatus: "RECEIVED" };
  } else {
    const ids = [...new Set(formData.getAll("ids").map(String))].filter((v) => uuidSchema.safeParse(v).success);
    if (!ids.length) return { error: t("rq.bulk.err.none"), values };
    if (ids.length > BULK_MAX) return { error: t("rq.bulk.err.tooMany", { max: BULK_MAX }), values };
    where = { id: { in: ids }, status: "SUBMITTED" };
  }
  const targets = await db.templateRequest.findMany({
    where,
    take: BULK_MAX + 1,
    orderBy: [{ submittedAt: "asc" }, { referenceNo: "asc" }],
    select: { id: true, referenceNo: true, reviewStatus: true },
  });
  if (targets.length > BULK_MAX) return { error: t("rq.bulk.err.tooMany", { max: BULK_MAX }), values };

  const ip = (await requestMeta()).ip;
  let done = 0;
  let same = 0;
  const failed: string[] = [];
  for (const r of targets) {
    const res = await editReceivedRequest({ adminId: admin.id, ip, requestId: r.id, edit });
    if (res.ok && res.changed.length) done++;
    else if (res.ok) same++;
    else failed.push(`${referenceText(r.referenceNo)}: ${explain(t, res)}`);
  }
  revalidatePath("/admin/requests");
  // Requests that already had these values are counted apart, so «edited» means really changed
  const sameNote = same ? `\n${t("rq.edit.bulk.same", { n: same })}` : "";
  if (!done && !failed.length) return { error: t("rq.edit.bulk.nothingChanged"), tone: "info", values };
  if (!done) return { error: t("rq.edit.bulk.noneDone", { list: failed.join("\n") }) + sameNote, values };
  return {
    ok: true,
    message: (failed.length ? t("rq.edit.bulk.partial", { n: done, failed: failed.length, list: failed.join("\n") }) : t("rq.edit.bulk.done", { n: done })) + sameNote,
  };
}

/** Edit of every field of one Received request. A changed text also goes through the AI check. */
async function editRequestActionImpl(requestId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const id = uuidSchema.safeParse(requestId);
  if (!id.success) return { error: t("rq.edit.err.notFound") };

  let rawVars: unknown = [];
  try {
    rawVars = JSON.parse(String(formData.get("variables") ?? "[]"));
  } catch {
    rawVars = [];
  }
  const content = normalizeTemplate(cleanTemplateText(String(formData.get("content") ?? "")), sanitizeSpecs(rawVars));
  const awareness = text(formData, "awarenessClientName");
  const edit: RequestEdit = {
    senderId: text(formData, "senderId") || undefined,
    senderType: text(formData, "senderType") || undefined,
    customerType: text(formData, "customerType") || undefined,
    awarenessClientName: awareness || null,
    templateName: text(formData, "templateName"),
    templateDescription: text(formData, "templateDescription"),
    content: content.text,
    variables: content.specs,
  };
  const values = {
    senderId: edit.senderId ?? "",
    senderType: edit.senderType ?? "",
    customerType: edit.customerType ?? "",
    awarenessClientName: awareness,
    templateName: edit.templateName ?? "",
    templateDescription: edit.templateDescription ?? "",
    content: content.text,
    variables: JSON.stringify(content.specs),
  };

  const res = await editReceivedRequest({ adminId: admin.id, ip: (await requestMeta()).ip, requestId: id.data, edit, runAi: true });
  if (!res.ok) {
    const client = res.flags?.length
      ? (await db.templateRequest.findUnique({ where: { id: id.data }, select: { client: { select: { name: true } } } }))?.client.name
      : "";
    return { error: explain(t, res, client ?? ""), values };
  }
  revalidatePath(`/admin/requests/${id.data}`);
  revalidatePath("/admin/requests");
  if (!res.changed.length) return { ok: true, message: t("rq.edit.unchanged"), values };
  const note = res.warnings.length ? ` ${res.warnings.map((w) => t(w, { name: "" })).join(" ")}` : "";
  return { ok: true, message: `${t("rq.edit.saved", { n: res.changed.length })}${note}`, values };
}

export async function bulkEditRequestsAction(...args: Parameters<typeof bulkEditRequestsActionImpl>) {
  return runLogged("requestEdit.bulkEditRequests", args, () => bulkEditRequestsActionImpl(...args));
}

export async function editRequestAction(...args: Parameters<typeof editRequestActionImpl>) {
  return runLogged("requestEdit.editRequest", args, () => editRequestActionImpl(...args));
}
