"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { requireAdmin } from "@/server/auth/dal";
import { requestMeta } from "@/server/http-meta";
import { emailSchema, fieldErrors, senderFormSchema, uuidSchema } from "@/lib/validation";
import { SENDER_DATA_FIELDS, SENDER_DATA_KEYS, isSenderDataKey, type SenderDataKey } from "@/lib/sender-fields";
import { SENDER_TYPES } from "@/lib/sender-types";
import { KNOWN_CUSTOMER_TYPES } from "@/server/import/columns";
import { overridesReady } from "@/server/sender-overrides";
import { runLogged } from "@/server/app-log";
import type { ActionState } from "@/lib/action-state";
import { getT } from "@/i18n/server";

const LIST = "/admin/senders";
const detail = (id: string) => `${LIST}/${id}`;

function parseId(id: unknown) {
  const r = uuidSchema.safeParse(id);
  if (!r.success) throw new Error("Invalid id");
  return r.data;
}

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

async function takenBy(nameKey: string, exceptId?: string) {
  return db.sender.findFirst({
    where: { nameKey, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { name: true },
  });
}

/** إضافة مرسل يدوياً. */
export async function createSenderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const values = { name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") };
  const parsed = senderFormSchema.safeParse(values);
  if (!parsed.success) return { fields: fieldErrors(parsed.error, t.x), values };

  const { name, description } = parsed.data;
  const nameKey = name.toLowerCase();
  const existing = await takenBy(nameKey);
  if (existing) {
    return { fields: { name: t("senders.err.exists", { name: existing.name }) }, values };
  }

  try {
    const sender = await db.sender.create({
      data: { name, nameKey, description, source: "MANUAL", createdById: admin.id, updatedById: admin.id },
    });
    await audit({
      adminId: admin.id,
      action: "sender.create",
      entityType: "sender",
      entityId: sender.id,
      metadata: { name },
      ip: (await requestMeta()).ip,
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { fields: { name: t("senders.err.justAdded") }, values };
    throw err;
  }

  revalidatePath(LIST);
  return { ok: true, message: t("senders.ok.added", { name }) };
}

/** تعديل الاسم والوصف. المرسل القادم من الإكسل: تغيير حالة الأحرف فقط. */
export async function updateSenderAction(senderId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const id = parseId(senderId);
  const values = { name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") };
  const parsed = senderFormSchema.safeParse(values);
  if (!parsed.success) return { fields: fieldErrors(parsed.error, t.x), values };

  const before = await db.sender.findUnique({ where: { id }, select: { name: true, nameKey: true, description: true, requestId: true } });
  if (!before) return { error: t("senders.err.notFound") };

  const { name, description } = parsed.data;
  const nameKey = name.toLowerCase();
  if (before.requestId && nameKey !== before.nameKey) {
    return {
      fields: { name: t("senders.err.excelCase", { upper: before.name.toUpperCase(), lower: before.name.toLowerCase() }) },
      values,
    };
  }
  if (nameKey !== before.nameKey) {
    const existing = await takenBy(nameKey, id);
    if (existing) return { fields: { name: t("senders.err.existsShort", { name: existing.name }) }, values };
  }

  try {
    await db.sender.update({ where: { id }, data: { name, nameKey, description, updatedById: admin.id } });
  } catch (err) {
    if (isUniqueViolation(err)) return { fields: { name: t("senders.err.used") }, values };
    throw err;
  }
  await audit({
    adminId: admin.id,
    action: "sender.update",
    entityType: "sender",
    entityId: id,
    metadata: { before: { name: before.name, description: before.description }, after: { name, description } },
  });
  revalidatePath(LIST);
  revalidatePath(detail(id));
  return { ok: true, message: t("clients.ok.saved") };
}

export async function toggleSenderAction(senderId: string) {
  const { admin } = await requireAdmin();
  const id = parseId(senderId);
  const sender = await db.sender.findUnique({ where: { id }, select: { isActive: true, name: true } });
  if (!sender) redirect(LIST);

  const isActive = !sender.isActive;
  await db.sender.update({ where: { id }, data: { isActive, updatedById: admin.id } });
  await audit({ adminId: admin.id, action: isActive ? "sender.enable" : "sender.disable", entityType: "sender", entityId: id, metadata: { name: sender.name } });
  revalidatePath(LIST);
  revalidatePath(detail(id));
}

/** الحذف للمرسل اليدوي غير المرتبط بالإكسل فقط؛ المرتبط يُعطَّل بدلاً من ذلك. */
export async function deleteSenderAction(senderId: string) {
  const { admin } = await requireAdmin();
  const id = parseId(senderId);
  const sender = await db.sender.findUnique({ where: { id }, select: { name: true, requestId: true } });
  if (!sender) redirect(LIST);
  if (sender.requestId) redirect(detail(id)); // لا يُحذف مرسل مرتبط بالإكسل

  await db.sender.delete({ where: { id } });
  await audit({ adminId: admin.id, action: "sender.delete", entityType: "sender", entityId: id, metadata: { name: sender.name } });
  revalidatePath(LIST);
  redirect(LIST);
}

// ── بيانات المرسل (من الإكسل) يعدّلها الأدمن، ولا يغيّرها رفع ملف جديد ──

const DATA_SELECT = {
  clientName: true,
  customerType: true,
  senderTypes: true,
  expiryDate: true,
  senderExpiryDate: true,
  enterpriseUnifiedNumber: true,
  crNumber: true,
  representativeName: true,
  representativeEmail: true,
  representativeMobile: true,
} as const;

type StoredValue = string | string[] | Date | null;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** نفس شكل القيمة للمقارنة: التاريخ YYYY-MM-DD، والقائمة بترتيب ثابت. */
function comparable(v: StoredValue): string {
  if (v === null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) return [...v].sort().join("|"); // ترتيب الأنواع لا يُعد تعديلاً
  return v;
}

async function updateSenderDataActionImpl(senderId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { admin } = await requireAdmin();
  const { t } = await getT();
  const id = parseId(senderId);

  const before = await db.sender.findUnique({ where: { id }, select: DATA_SELECT });
  if (!before) return { error: t("senders.err.notFound") };

  const values: Record<string, string> = {};
  const fields: Record<string, string> = {};
  const next: Record<SenderDataKey, StoredValue> = { ...before };

  for (const f of SENDER_DATA_FIELDS) {
    if (f.kind === "types") {
      const picked = formData.getAll(f.key).map(String);
      // أنواع من الملف غير الأربعة المعروفة تبقى كما هي (لا تظهر في النموذج)
      const unknown = before.senderTypes.filter((x) => !(SENDER_TYPES as readonly string[]).includes(x));
      next.senderTypes = [...SENDER_TYPES.filter((x) => picked.includes(x)), ...unknown];
      values[f.key] = picked.join(",");
      continue;
    }
    const raw = String(formData.get(f.key) ?? "").trim();
    values[f.key] = raw;
    if (f.kind === "date") {
      if (!raw) next[f.key] = null;
      else if (!DAY.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) fields[f.key] = t("senderData.err.date");
      else next[f.key] = new Date(`${raw}T00:00:00Z`);
      continue;
    }
    if (raw.length > f.max) {
      fields[f.key] = t("senderData.err.tooLong", { max: f.max });
      continue;
    }
    if (f.kind === "customerType" && raw && !(KNOWN_CUSTOMER_TYPES as string[]).includes(raw) && raw !== before.customerType) {
      fields[f.key] = t("senderData.err.customerType");
      continue;
    }
    if (f.kind === "email" && raw && !emailSchema.safeParse(raw).success) {
      fields[f.key] = t("senderData.err.email");
      continue;
    }
    next[f.key] = raw || null;
  }
  if (Object.keys(fields).length) return { fields, values };

  const changed = SENDER_DATA_KEYS.filter((k) => comparable(before[k]) !== comparable(next[k]));
  if (changed.length === 0) return { ok: true, message: t("senderData.ok.nothing") };

  if (!(await overridesReady())) return { error: t("senderData.err.migration"), values };

  const data: Prisma.SenderUpdateInput = { updatedBy: { connect: { id: admin.id } } };
  for (const k of changed) (data as Record<string, unknown>)[k] = next[k];

  const now = new Date();
  await db.$transaction([
    db.sender.update({ where: { id }, data, select: { id: true } }),
    ...changed.map((field) =>
      db.senderOverride.upsert({
        where: { senderId_field: { senderId: id, field } },
        create: { senderId: id, field, updatedById: admin.id, updatedAt: now },
        update: { updatedById: admin.id, updatedAt: now },
      }),
    ),
  ]);
  await audit({
    adminId: admin.id,
    action: "sender.dataUpdate",
    entityType: "sender",
    entityId: id,
    metadata: {
      fields: changed,
      before: Object.fromEntries(changed.map((k) => [k, comparable(before[k]) || null])),
      after: Object.fromEntries(changed.map((k) => [k, comparable(next[k]) || null])),
    },
  });
  revalidatePath(LIST);
  revalidatePath(detail(id));
  return { ok: true, message: t("senderData.ok.saved", { count: changed.length }) };
}

/** يزيل علامة «معدّل يدوياً»: يأخذ الحقل قيمته من الملف في أول رفع قادم. */
async function revertSenderFieldActionImpl(senderId: string, field: string): Promise<void> {
  const { admin } = await requireAdmin();
  const id = parseId(senderId);
  if (!isSenderDataKey(field)) throw new Error("Invalid field");
  if (!(await overridesReady())) redirect(detail(id));

  const removed = await db.$transaction(async (tx) => {
    const r = await tx.senderOverride.deleteMany({ where: { senderId: id, field } });
    // بصمة الصف تُمسح حتى يُحدَّث المرسل من الملف القادم ولو لم يتغير الملف
    if (r.count > 0) await tx.sender.update({ where: { id }, data: { rowHash: null }, select: { id: true } });
    return r.count;
  });
  if (removed > 0) {
    await audit({ adminId: admin.id, action: "sender.dataRevert", entityType: "sender", entityId: id, metadata: { field } });
  }
  revalidatePath(detail(id));
}

export async function updateSenderDataAction(
  ...args: Parameters<typeof updateSenderDataActionImpl>
): Promise<Awaited<ReturnType<typeof updateSenderDataActionImpl>>> {
  return runLogged("sender.dataUpdate", args, () => updateSenderDataActionImpl(...args));
}

export async function revertSenderFieldAction(
  ...args: Parameters<typeof revertSenderFieldActionImpl>
): Promise<Awaited<ReturnType<typeof revertSenderFieldActionImpl>>> {
  return runLogged("sender.dataRevert", args, () => revertSenderFieldActionImpl(...args));
}
