import type { MessageKey } from "@/i18n/messages/ar";

/**
 * بيانات المرسل القادمة من ملف الإكسل التي يعدّلها الأدمن يدوياً.
 * الحقل المعدّل يُعلَّم في sender_overrides فلا يغيّره رفع ملف جديد.
 * رقم طلب STC وحالته وتاريخه لا تُعدَّل: هي مرجع المزامنة.
 */
export const SENDER_DATA_FIELDS = [
  { key: "clientName", kind: "text", max: 255, label: "col.client" },
  { key: "customerType", kind: "customerType", max: 30, label: "senderDetail.customerType" },
  { key: "senderTypes", kind: "types", max: 0, label: "col.senderType" },
  { key: "expiryDate", kind: "date", max: 0, label: "senderDetail.requestExpiry" },
  { key: "senderExpiryDate", kind: "date", max: 0, label: "senderDetail.senderExpiry" },
  { key: "enterpriseUnifiedNumber", kind: "text", max: 40, label: "senderDetail.unified", ltr: true },
  { key: "crNumber", kind: "text", max: 40, label: "senderDetail.cr", ltr: true },
  { key: "representativeName", kind: "text", max: 150, label: "senderDetail.repName" },
  { key: "representativeEmail", kind: "email", max: 254, label: "senderDetail.repEmail", ltr: true },
  { key: "representativeMobile", kind: "text", max: 20, label: "senderDetail.repMobile", ltr: true },
] as const satisfies readonly { key: string; kind: string; max: number; label: MessageKey; ltr?: boolean }[];

export type SenderDataKey = (typeof SENDER_DATA_FIELDS)[number]["key"];

export const SENDER_DATA_KEYS = SENDER_DATA_FIELDS.map((f) => f.key) as SenderDataKey[];

export const isSenderDataKey = (k: unknown): k is SenderDataKey =>
  typeof k === "string" && (SENDER_DATA_KEYS as string[]).includes(k);

/** القيم كما تُعرض في النموذج: نص، أو YYYY-MM-DD للتواريخ، أو قائمة للأنواع. */
export type SenderDataValues = {
  [K in SenderDataKey]: K extends "senderTypes" ? string[] : string;
};
