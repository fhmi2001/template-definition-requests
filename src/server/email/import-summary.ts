import "server-only";
import { db } from "@/server/db";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { makeT } from "@/i18n/translate";
import { messageSignature } from "@/lib/template-rules";
import { referenceText } from "@/server/requests";
import { escapeHtml as e, sendEmail } from "./send";
import { MAIL, emailLayout } from "./layout";
import { renderTemplateCards, textTemplateCards, type TemplateCard } from "./template-cards";

/** templateName اختياري في القاعدة (String?)، فيُعرض «—» لا كلمة null. */
type Created = {
  referenceNo: number;
  senderName: string;
  senderType: string;
  templateName: string | null;
  templateDescription: string | null;
  content: string | null;
  awarenessClientName: string | null;
};

/** بريد واحد بملخص دفعة الإكسل (بدل بريد استلام لكل طلب)، فيه كل قالب ببياناته ورقمه. */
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
    const cards: TemplateCard[] = args.created.map((c) => ({
      ref: referenceText(c.referenceNo),
      status: "RECEIVED",
      senderName: c.senderName,
      senderType: c.senderType,
      templateName: c.templateName,
      templateDescription: c.templateDescription,
      content: c.content,
      signature: messageSignature(c.senderType, c.awarenessClientName),
    }));
    const html = emailLayout(
      locale,
      `<h1 style="margin:0 0 12px;font-size:20px">${e(t("mail.bulk.heading"))}</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.8;color:${MAIL.ink2}">${e(t("mail.bulk.body", { n }))}</p>
      ${args.skipped ? `<p style="margin:0 0 12px;font-size:14px;color:${MAIL.muted}">${e(t("mail.bulk.skipped", { n: args.skipped }))}</p>` : ""}
      ${renderTemplateCards(locale, cards)}
      <p style="margin:24px 0 0;font-size:12px;line-height:1.8;color:${MAIL.subtle}">${e(t("mail.footer"))}</p>`,
      680,
    );
    const text = [t("mail.bulk.heading"), t("mail.bulk.body", { n }), "", ...textTemplateCards(locale, cards), t("mail.footer")].join("\n");
    await sendEmail({ to, subject: t("mail.bulk.subject", { n }), html, text }, { kind: "import", clientId: args.clientId, refs: args.created.map((c) => c.referenceNo) });
  } catch (err) {
    console.error("[request-import] تعذّر إرسال بريد ملخص الدفعة", err);
  }
}
