"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/lib/action-state";
import { audit } from "@/server/audit";
import { requireSuperAdmin } from "@/server/auth/dal";
import { requestMeta } from "@/server/http-meta";
import { runAiCheck } from "@/server/ai/check";
import { AI_MODES, AI_SCOPES, getAiSettings, saveAiSettings } from "@/server/ai/settings";
import { getT } from "@/i18n/server";

const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
const schema = z.object({
  model: z.string().trim().min(3).max(60).regex(/^[a-z0-9._-]+$/i),
  mode: z.enum(AI_MODES),
  scope: z.enum(AI_SCOPES),
  monthlyBudgetUsd: num(0, 100000),
  priceInPerM: num(0, 1000),
  priceOutPerM: num(0, 1000),
  usdToSar: num(0.1, 100),
  workspaceId: z.string().trim().max(80).regex(/^[\w-]*$/),
});

/** حفظ إعدادات الربط مع Claude. الرمز اختياري: الفارغ يُبقي المحفوظ، وخانة الحذف تمسحه. */
export async function saveAiSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireSuperAdmin();
  const { t } = await getT();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[String(i.path[0])] = t("ai.err.invalid");
    return { error: t("ai.err.fix"), fields };
  }
  const token = String(formData.get("token") ?? "").trim();
  if (token && !/^sk-ant-[\w-]{20,}$/.test(token)) return { error: t("ai.err.fix"), fields: { token: t("ai.err.token") } };
  const clear = formData.get("clearToken") === "1";
  await saveAiSettings(
    { ...parsed.data, enabled: formData.get("enabled") === "1", token: clear ? null : token || undefined },
    admin.id,
  );
  await audit({
    adminId: admin.id,
    action: "ai.settings",
    entityType: "settings",
    entityId: "ai",
    metadata: { ...parsed.data, enabled: formData.get("enabled") === "1", tokenChanged: !!token, tokenCleared: clear },
    ip: (await requestMeta()).ip,
  });
  revalidatePath("/admin/settings");
  return { ok: true, message: t("ai.saved") };
}

/** اختبار الاتصال برسالة عيّنة: يُسجَّل في التقرير بنوع «اختبار» ويُحتسب في التكلفة. */
export async function testAiAction(): Promise<ActionState> {
  await requireSuperAdmin();
  const { t } = await getT();
  const s = await getAiSettings();
  if (!s.tokenEnc) return { error: t("ai.test.noToken") };
  const r = await runAiCheck({ kind: "test", senderType: "Service", text: "رمز التحقق #Var1# لعملية شراء بمبلغ #Var2# ريال لدى #Var3#" });
  revalidatePath("/admin/settings");
  if (!r.ran) return { error: t("ai.test.noToken") };
  if (r.error) return { error: t("ai.test.fail", { code: r.error }) };
  return { ok: true, message: t("ai.test.ok") };
}
