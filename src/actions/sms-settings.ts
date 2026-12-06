"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/lib/action-state";
import { audit } from "@/server/audit";
import { requireSuperAdmin } from "@/server/auth/dal";
import { requestMeta } from "@/server/http-meta";
import { normalizeMobile } from "@/lib/mobile";
import { getSmsSettings, saveSmsSettings } from "@/server/sms/settings";
import { sendSms } from "@/server/sms/send";
import { getT } from "@/i18n/server";

const schema = z.object({ senderName: z.string().trim().min(1).max(11).regex(/^[A-Za-z0-9 ._-]+$/) });

/** حفظ إعدادات SMS. التوكن اختياري: الفارغ يُبقي المحفوظ، وخانة الحذف تمسحه. */
export async function saveSmsSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireSuperAdmin();
  const { t } = await getT();
  const parsed = schema.safeParse({ senderName: String(formData.get("senderName") ?? "") });
  if (!parsed.success) return { error: t("sms.err.fix"), fields: { senderName: t("sms.err.sender") } };
  const token = String(formData.get("token") ?? "").trim();
  if (token && !/^[\w.~+/=-]{10,}$/.test(token)) return { error: t("sms.err.fix"), fields: { token: t("sms.err.token") } };
  const clear = formData.get("clearToken") === "1";
  const enabled = formData.get("enabled") === "1";
  const cur = await getSmsSettings();
  if (enabled && !token && !cur.tokenEnc) return { error: t("sms.err.fix"), fields: { token: t("sms.err.needToken") } };
  await saveSmsSettings({ enabled, senderName: parsed.data.senderName, token: clear ? null : token || undefined }, admin.id);
  await audit({
    adminId: admin.id,
    action: "sms.settings",
    entityType: "settings",
    entityId: "sms",
    metadata: { enabled, senderName: parsed.data.senderName, tokenChanged: !!token, tokenCleared: clear },
    ip: (await requestMeta()).ip,
  });
  revalidatePath("/admin/settings");
  return { ok: true, message: t("sms.saved") };
}

/** رسالة اختبار إلى جوال يدخله المشرف (تكلّف رصيداً وتظهر في التقرير بنوع «اختبار»). */
export async function testSmsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireSuperAdmin();
  const { t } = await getT();
  const to = normalizeMobile(formData.get("mobile"));
  if (!to) return { error: t("clients.err.mobile") };
  const s = await getSmsSettings();
  if (!s.tokenEnc) return { error: t("sms.test.noToken") };
  const r = await sendSms({ to, text: "Deewan portal SMS test", purpose: "test", ip: (await requestMeta()).ip });
  await audit({ adminId: admin.id, action: "sms.test", entityType: "settings", entityId: "sms", metadata: { ok: r.ok } });
  revalidatePath("/admin/settings");
  if (!r.ok) return { error: t("sms.test.fail", { code: r.error }) };
  return { ok: true, message: t("sms.test.ok") };
}
