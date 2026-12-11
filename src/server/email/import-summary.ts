import "server-only";
import { db } from "@/server/db";
import { DEFAULT_LOCALE, dirOf, isLocale } from "@/i18n/config";
import { makeT } from "@/i18n/translate";
import { referenceText } from "@/server/requests";
import { escapeHtml as e, sendEmail } from "./send";
import { MAIL, emailLayout } from "./layout";

/** templateName اختياري في القاعدة (String?)، فيُعرض خلية فارغة لا كلمة null. */
type Created = { referenceNo: number; senderName: string; senderType: string; templateName: string | null };

/** بريد واحد بملخص دفعة الإكسل (بدل بريد استلام لكل طلب). */
export async function sendImportSummary(args: { clientId: string; userId: string | null; to?: string | null; locale: string; created: Created[]; skipped: number }) {
  try {
    const user = args.userId ? await db.user.findUnique({ where: { id: args.userId }, select: { email: true, isActive: true } }) : null;
    // بريد الإشعارات الذي أدخله المشرف عند الرفع نيابةً عن العميل يتقدّم على غيره
    const to =
      args.to ??
      (user?.isActive ? user.email : null) ??
      (await db.user.findFirst({ where: { clientId: args.clientId, isActive: true }, orderBy: { createdAt: "asc" }, select: { email: true } }))?.email;
    if (!to) return;
    const locale = isLocale(args.locale) ? args.locale : DEFAULT_LOCALE;
    const t = makeT(locale);
    const n = args.created.length;
    const align = dirOf(locale) === "rtl" ? "right" : "left";
    const cell = `padding:8px 10px;border-top:1px solid ${MAIL.hair};text-align:${align};vertical-align:top`;
    const rows = args.created
      .map(
        (c) => `<tr><td dir="ltr" style="${cell};font-family:Consolas,monospace">${e(referenceText(c.referenceNo))}</td><td dir="ltr" style="${cell}">${e(c.senderName)}</td><td dir="ltr" style="${cell}">${e(c.senderType)}</td><td dir="auto" style="${cell}">${e(c.templateName ?? "")}</td></tr>`,
      )
      .join("");
    const html = emailLayout(
      locale,
      `<h1 style="margin:0 0 12px;font-size:20px">${e(t("mail.bulk.heading"))}</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.8;color:${MAIL.ink2}">${e(t("mail.bulk.body", { n }))}</p>
      ${args.skipped ? `<p style="margin:0 0 12px;font-size:14px;color:${MAIL.muted}">${e(t("mail.bulk.skipped", { n: args.skipped }))}</p>` : ""}
      <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px">
        <tr style="color:${MAIL.muted}"><th style="${cell}">${e(t("mail.bulk.ref"))}</th><th style="${cell}">${e(t("mail.bulk.sender"))}</th><th style="${cell}">${e(t("mail.bulk.type"))}</th><th style="${cell}">${e(t("mail.bulk.template"))}</th></tr>
        ${rows}
      </table>`,
      680,
    );
    const text = [t("mail.bulk.heading"), t("mail.bulk.body", { n }), "", ...args.created.map((c) => `${referenceText(c.referenceNo)} | ${c.senderName} | ${c.senderType} | ${c.templateName ?? ""}`)].join("\n");
    await sendEmail({ to, subject: t("mail.bulk.subject", { n }), html, text });
  } catch (err) {
    console.error("[request-import] تعذّر إرسال بريد ملخص الدفعة", err);
  }
}
