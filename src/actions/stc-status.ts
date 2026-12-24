"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { requestMeta } from "@/server/http-meta";
import { runLogged } from "@/server/app-log";
import { getT } from "@/i18n/server";
import { audit } from "@/server/audit";
import { REJECTION_REASON_MAX, REJECTION_REASON_MIN } from "@/lib/review-status";
import { uuidSchema } from "@/lib/validation";
import { applyStatusChange, notifyMany } from "@/server/request-review";
import { STC_FILE_MAX_BYTES, StcFileError, buildPlan, readStcReport, type Plan } from "@/server/stc-status";
import type { MessageKey } from "@/i18n/translate";

export type StcPreviewState = { error?: string; plan?: Plan; fileName?: string; readAt?: number };
export type StcApplyState = { error?: string; message?: string; ok?: boolean };

const APPLY_MAX = 2000;

/** Step 1: read STC's report and show what would change. Nothing is written. */
async function previewStcReportActionImpl(_prev: StcPreviewState, formData: FormData): Promise<StcPreviewState> {
  await requireAdmin();
  const { t } = await getT();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: t("stc.err.noFile") };
  if (!/\.xlsx$/i.test(file.name)) return { error: t("ci.local.xlsxOnly") };
  if (file.size > STC_FILE_MAX_BYTES) return { error: t("upload.tooBig", { mb: 10 }) };
  try {
    const rows = await readStcReport(await file.arrayBuffer());
    return { plan: await buildPlan(rows), fileName: file.name, readAt: Date.now() };
  } catch (err) {
    if (err instanceof StcFileError) return { error: t(err.message as MessageKey) };
    throw err;
  }
}

/**
 * Step 2: apply. Approves the chosen «مُرسل» requests and rejects those given a reason.
 * Each request is checked again here: only a «مُرسل» request with an STC Id changes.
 */
async function applyStcStatusActionImpl(_prev: StcApplyState, formData: FormData): Promise<StcApplyState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const ip = (await requestMeta()).ip;
  const silent = formData.get("silent") === "on";
  const approveIds = formData.getAll("approve").map(String).filter((v) => uuidSchema.safeParse(v).success);
  const rejects = new Map<string, string>();
  for (const [k, v] of formData.entries()) {
    const m = /^reason:(.+)$/.exec(k);
    const reason = String(v).trim();
    if (m && reason && uuidSchema.safeParse(m[1]).success) rejects.set(m[1], reason);
  }
  for (const reason of rejects.values()) {
    if (reason.length < REJECTION_REASON_MIN || reason.length > REJECTION_REASON_MAX)
      return { error: t("stc.err.reasonLength", { min: REJECTION_REASON_MIN, max: REJECTION_REASON_MAX }) };
  }
  const ids = [...new Set([...approveIds, ...rejects.keys()])];
  if (!ids.length) return { error: t("stc.err.nothing") };
  if (ids.length > APPLY_MAX) return { error: t("stc.err.tooManyApply", { n: APPLY_MAX }) };

  const requests = await db.templateRequest.findMany({
    where: { id: { in: ids }, status: "SUBMITTED", reviewStatus: "UNDER_REVIEW", authorityRef: { not: null } },
    select: { id: true, reviewStatus: true, referenceNo: true, authorityRef: true },
  });
  const changed: string[] = [];
  let approved = 0;
  let rejected = 0;
  for (const r of requests) {
    const reason = rejects.get(r.id);
    const status = reason ? "REJECTED" : "APPROVED";
    if (!reason && !approveIds.includes(r.id)) continue;
    const changeId = await applyStatusChange({ adminId: admin.id, ip, request: r, status, reason: reason ?? "", authorityRef: r.authorityRef, silent, bulk: true });
    if (!changeId) continue;
    changed.push(changeId);
    if (reason) rejected++;
    else approved++;
  }
  const skipped = ids.length - approved - rejected;
  await audit({ adminId: admin.id, action: "request.stc_status_sync", entityType: "template_request", entityId: null, metadata: { approved, rejected, skipped, silent }, ip: ip ?? undefined });
  // «مقبول» و«مرفوض» تنتظر البريد المجمّع (9 صباحاً و9 مساءً)؛ notifyMany لا يرسل لها شيئاً الآن
  if (!silent && changed.length) after(() => notifyMany(changed));
  revalidatePath("/admin/requests");
  revalidatePath("/admin/stc-status");
  return { ok: true, message: t(silent ? "stc.ok.silent" : "stc.ok", { approved, rejected, skipped }) };
}

export async function previewStcReportAction(...args: Parameters<typeof previewStcReportActionImpl>): Promise<Awaited<ReturnType<typeof previewStcReportActionImpl>>> {
  return runLogged("stcStatus.preview", args, () => previewStcReportActionImpl(...args));
}
export async function applyStcStatusAction(...args: Parameters<typeof applyStcStatusActionImpl>): Promise<Awaited<ReturnType<typeof applyStcStatusActionImpl>>> {
  return runLogged("stcStatus.apply", args, () => applyStcStatusActionImpl(...args));
}
