import "server-only";
import { db } from "@/server/db";

export const EMAIL_KINDS = ["otp", "received", "status", "import", "digest_sent", "digest_decided", "errors"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export type EmailLogInfo = {
  kind: EmailKind;
  clientId?: string | null;
  refs?: (number | null)[];
  approved?: number;
  rejected?: number;
};

/** One line in the email report. Never throws: a failed log must not fail the email or the request. */
export async function logEmail(info: EmailLogInfo, to: string, subject: string, status: "SENT" | "FAILED" | "SKIPPED", error?: string | null) {
  try {
    let clientId = info.clientId ?? null;
    // OTP emails know only the address: the client comes from the user account (admins have none)
    if (!clientId) clientId = (await db.user.findUnique({ where: { email: to.toLowerCase() }, select: { clientId: true } }))?.clientId ?? null;
    const refs = (info.refs ?? []).filter((n): n is number => typeof n === "number");
    await db.emailLog.create({
      data: {
        kind: info.kind,
        toEmail: to.slice(0, 254),
        clientId,
        subject: subject.slice(0, 300),
        status,
        error: error ? error.slice(0, 500) : null,
        templateCount: refs.length,
        approvedCount: info.approved ?? 0,
        rejectedCount: info.rejected ?? 0,
        refs,
      },
    });
  } catch (err) {
    // Before the migration is applied the table does not exist: emails still go out
    console.error("[email-log] تعذّر تسجيل الإيميل", info.kind, err instanceof Error ? err.message : err);
  }
}
