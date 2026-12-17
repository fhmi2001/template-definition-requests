import type { ReviewStatus } from "@/generated/prisma/enums";

/**
 * Status emails that are not sent at once but gathered into one email per client, twice a day (Riyadh time):
 * - sent:    «مُرسل» (UNDER_REVIEW) at 8:00 and 20:00
 * - decided: «مقبول» / «مرفوض» at 9:00 and 21:00
 * Login emails, the per-request «received» email and the Excel summary are sent at once as before.
 */
export const DIGESTS = {
  sent: { statuses: ["UNDER_REVIEW"], hours: [8, 20] },
  decided: { statuses: ["APPROVED", "REJECTED"], hours: [9, 21] },
} as const satisfies Record<string, { statuses: readonly ReviewStatus[]; hours: readonly number[] }>;

export type DigestKind = keyof typeof DIGESTS;
export const isDigestKind = (v: unknown): v is DigestKind => v === "sent" || v === "decided";

export function digestKindOf(status: ReviewStatus): DigestKind | null {
  if ((DIGESTS.sent.statuses as readonly ReviewStatus[]).includes(status)) return "sent";
  if ((DIGESTS.decided.statuses as readonly ReviewStatus[]).includes(status)) return "decided";
  return null;
}

/** Changes made before the digest went live were already emailed one by one; never pick them up. */
export const DIGEST_SINCE = new Date("2026-12-17T00:00:00Z");

/** emailError while a digest run owns a change, so two runs never send it twice. */
export const DIGEST_CLAIM = "digest-sending";
/** emailError for a change dropped because the request moved on before the digest ran. */
export const DIGEST_SUPERSEDED = "superseded";
