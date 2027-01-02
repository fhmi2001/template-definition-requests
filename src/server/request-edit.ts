import "server-only";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { findClientSender } from "@/server/client-senders";
import { checkDraftComplete, duplicateKey, getPledge } from "@/server/requests";
import { isBlockingFlag, runAiCheck } from "@/server/ai/check";
import { getAiSettings } from "@/server/ai/settings";
import { keptDescriptionTemplateSchema, templateSchema, senderNameKey } from "@/lib/validation";
import { AWARENESS } from "@/lib/sender-types";
import { KNOWN_CUSTOMER_TYPES } from "@/server/import/columns";
import { changeVariables, sanitizeSpecs, type VariableSpec, type VariableTarget } from "@/lib/template-rules";
import type { MessageKey } from "@/i18n/translate";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Edits an admin can make to a request that is still Received.
 * Every edit goes through the same full check a client's submission does (checkDraftComplete),
 * so nothing is saved that the client could not have submitted. Edits are silent (no email).
 */
export type RequestEdit = {
  /** a sender of the request's own client */
  senderId?: string;
  /** bulk: a sender name, looked up among the request's own client's senders */
  senderName?: string;
  senderType?: string;
  /** the request's own Customer Type; the sender's record is not changed */
  customerType?: string;
  awarenessClientName?: string | null;
  templateName?: string;
  /** bulk: added before / after the current template name */
  namePrefix?: string;
  nameSuffix?: string;
  templateDescription?: string;
  content?: string;
  variables?: VariableSpec[];
  /** bulk: a new type and/or length for some of the request's variables */
  varChange?: { target: VariableTarget; patch: Partial<VariableSpec> };
};

export type EditResult =
  | { ok: true; changed: string[]; warnings: MessageKey[] }
  | { ok: false; message: MessageKey; params?: Record<string, string | number>; rules?: { title: unknown }[]; flags?: string[] };

const EDITABLE = ["senderName", "senderType", "customerType", "awarenessClientName", "templateName", "templateDescription", "content", "variables"] as const;

export async function editReceivedRequest(input: { adminId: string; ip?: string; requestId: string; edit: RequestEdit; runAi?: boolean }): Promise<EditResult> {
  const r = await db.templateRequest.findUnique({ where: { id: input.requestId } });
  if (!r || r.status !== "SUBMITTED") return { ok: false, message: "rq.edit.err.notFound" };
  if (r.reviewStatus !== "RECEIVED") return { ok: false, message: "rq.edit.err.notReceived" };
  const e = input.edit;

  // The sender: by id (single edit) or by name within the request's own client (bulk)
  let senderId = r.senderId;
  if (e.senderId || e.senderName) {
    let found: { id: string } | null = null;
    if (e.senderId) found = await findClientSender(r.clientId, e.senderId);
    else {
      const key = senderNameKey(e.senderName ?? "");
      found = await db.sender.findFirst({ where: { clientId: r.clientId, nameKey: key, isActive: true, missingFromFile: false }, select: { id: true } });
    }
    if (!found) return { ok: false, message: "rq.edit.err.senderNotClient", params: { name: e.senderName ?? "" } };
    senderId = found.id;
  }
  const sender = senderId ? await findClientSender(r.clientId, senderId) : null;
  if (!sender) return { ok: false, message: "req.check.senderGone" };

  const senderType = e.senderType ?? r.senderType;
  if (e.customerType && !KNOWN_CUSTOMER_TYPES.includes(e.customerType) && e.customerType !== r.customerType && e.customerType !== sender.customerType) {
    return { ok: false, message: "senderData.err.customerType" };
  }
  // The type chosen here; else a new sender brings its own; else the request keeps what it has (an earlier choice is not undone)
  const customerType = e.customerType ?? (sender.id !== r.senderId ? sender.customerType : (r.customerType ?? sender.customerType));
  const templateName = e.templateName ?? `${e.namePrefix ?? ""}${r.templateName ?? ""}${e.nameSuffix ?? ""}`;
  const keptDescription = e.templateDescription === undefined || e.templateDescription.trim() === (r.templateDescription ?? "").trim();
  const parsedTemplate = (keptDescription ? keptDescriptionTemplateSchema : templateSchema).safeParse({ templateName, templateDescription: e.templateDescription ?? r.templateDescription ?? "" });
  if (!parsedTemplate.success) return { ok: false, message: parsedTemplate.error.issues[0].message as MessageKey };

  const oldVariables = sanitizeSpecs(r.variables);
  const nextVariables = e.variables ?? (e.varChange ? changeVariables(oldVariables, e.varChange.target, e.varChange.patch) : oldVariables);

  const next = {
    ...r,
    senderId: sender.id,
    senderName: sender.name,
    senderType,
    customerType,
    // Client Name belongs to Awareness only
    awarenessClientName: senderType === AWARENESS ? (e.awarenessClientName !== undefined ? e.awarenessClientName : r.awarenessClientName) : null,
    templateName: parsedTemplate.data.templateName,
    templateDescription: parsedTemplate.data.templateDescription,
    content: e.content ?? r.content,
    variables: nextVariables as unknown as Prisma.JsonValue,
  };

  const pledge = await getPledge(r.id);
  // An edit that leaves the sender, name and text alone makes no new duplicate, so an old one does not block it
  const keptIdentity = next.senderId === r.senderId && duplicateKey(next) === duplicateKey(r);
  const runCheck = (type: string | null, draft: typeof next = next) =>
    checkDraftComplete(draft, { ...sender, customerType: type }, pledge?.mimeType === "application/pdf" ? pledge : null, { skipDuplicateCheck: keptIdentity, keptDescription });
  const check = await runCheck(customerType);
  if (!check.ok) {
    // Only the new Customer Type breaks the rules (more than 5 variables, or a length above 30): say so, not «check the text»
    if (check.message === "req.check.content" && customerType !== r.customerType && (await runCheck(r.customerType)).ok) {
      return { ok: false, message: "rq.edit.err.customerType" };
    }
    // Only a variable's new type Link breaks the rules (no full https:// link right before it, or a financial OTP): say so too
    const newLink = nextVariables.some((v, i) => v.type === "URL" && oldVariables[i]?.type !== "URL");
    if (check.message === "req.check.content" && newLink && next.content === r.content) {
      const withOldTypes = nextVariables.map((v, i) => (v.type === "URL" ? { ...v, type: oldVariables[i]?.type ?? v.type } : v));
      if ((await runCheck(customerType, { ...next, variables: withOldTypes as unknown as Prisma.JsonValue })).ok) return { ok: false, message: "rq.edit.err.linkVar" };
    }
    // Only a variable's new length breaks the rules (over 30, or the 40% limit of a non-Service message)
    const newLength = nextVariables.some((v, i) => oldVariables[i] && v.length !== oldVariables[i].length);
    if (check.message === "req.check.content" && newLength && next.content === r.content) {
      const withOldLengths = nextVariables.map((v, i) => ({ ...v, length: oldVariables[i] ? oldVariables[i].length : v.length }));
      if ((await runCheck(customerType, { ...next, variables: withOldLengths as unknown as Prisma.JsonValue })).ok) return { ok: false, message: "rq.edit.err.varLength" };
    }
    return { ok: false, message: check.message };
  }

  // A changed text or type goes through the AI check too, as on the client side
  const warnings: MessageKey[] = [];
  const textChanged = next.content !== r.content || next.senderType !== r.senderType || next.awarenessClientName !== r.awarenessClientName;
  if (input.runAi && textChanged) {
    const ai = await runAiCheck({
      text: next.content ?? "",
      companyName: next.awarenessClientName,
      senderType: next.senderType,
      requestId: r.id,
      clientName: sender.clientName || ((await db.client.findUnique({ where: { id: r.clientId }, select: { name: true } }))?.name ?? null),
      senderName: sender.name,
    });
    if (ai.ran && !ai.error && ai.flags.length) {
      const blocking = (await getAiSettings().catch(() => null))?.mode === "blocking";
      const hard = ai.flags.filter((f) => isBlockingFlag(f, blocking));
      if (hard.length) return { ok: false, message: "rq.edit.err.ai", flags: [...ai.flags] };
      for (const f of ai.flags) warnings.push(`req.ai.${f}` as MessageKey);
    }
  }

  const changed = EDITABLE.filter((k) => JSON.stringify(next[k] ?? null) !== JSON.stringify(k === "variables" ? sanitizeSpecs(r.variables) : (r[k] ?? null)));
  if (!changed.length) return { ok: true, changed, warnings };

  // Only while still Received: another admin may have changed the status in the meantime
  const saved = await db.templateRequest.updateMany({
    where: { id: r.id, status: "SUBMITTED", reviewStatus: "RECEIVED" },
    data: {
      senderId: next.senderId,
      senderName: next.senderName,
      senderType: next.senderType,
      awarenessClientName: next.awarenessClientName,
      templateName: next.templateName,
      templateDescription: next.templateDescription,
      content: next.content,
      variables: next.variables as Prisma.InputJsonValue,
      customerType: next.customerType,
      exceptions: check.evaluation.exceptions,
    },
  });
  if (saved.count === 0) return { ok: false, message: "rq.edit.err.notReceived" };
  // Before and after of each changed field, so the request's history shows what the admin edited
  const before = Object.fromEntries(changed.map((k) => [k, k === "variables" ? sanitizeSpecs(r.variables) : r[k]]));
  const after = Object.fromEntries(changed.map((k) => [k, next[k]]));
  await audit({
    adminId: input.adminId,
    action: "request.edit",
    entityType: "template_request",
    entityId: r.id,
    metadata: { changed, before, after } as Prisma.InputJsonValue,
    ip: input.ip,
  });
  return { ok: true, changed, warnings };
}
