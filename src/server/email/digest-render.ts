import "server-only";
import type { Locale } from "@/i18n/config";
import { makeT } from "@/i18n/translate";
import type { DigestKind } from "@/lib/email-digest";
import { escapeHtml as e } from "./send";
import { MAIL, emailLayout } from "./layout";
import { renderTemplateCards, textTemplateCards, type TemplateCard } from "./template-cards";

const APP_URL = (process.env.APP_URL || "https://template.codemeld.io").replace(/\/+$/, "");
/** The client's «طلباتي» page, where each request's status and details can be checked. */
export const REQUESTS_URL = `${APP_URL}/requests`;

/** One email listing every template in a twice-daily digest. */
export function renderDigest(kind: DigestKind, locale: Locale, cards: TemplateCard[]) {
  const t = makeT(locale);
  const n = cards.length;
  const approved = cards.filter((c) => c.status === "APPROVED").length;
  const rejected = cards.filter((c) => c.status === "REJECTED").length;
  const subject = kind === "sent" ? t("mail.digest.sent.subject", { n }) : t("mail.digest.decided.subject", { approved, rejected });
  const heading = kind === "sent" ? t("mail.digest.sent.heading") : t("mail.digest.decided.heading");
  const intro =
    kind === "sent"
      ? [t("mail.digest.sent.body", { n })]
      : [t("mail.digest.decided.body", { approved, rejected }), ...(rejected ? [t("mail.digest.decided.rejectedHint")] : [])];
  const link = t("mail.digest.link");

  const html = emailLayout(
    locale,
    `<h1 style="margin:0 0 12px;font-size:20px">${e(heading)}</h1>
      ${intro.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.8;color:${MAIL.ink2}">${e(p)}</p>`).join("")}
      ${renderTemplateCards(locale, cards)}
      <p style="margin:18px 0 0;font-size:14px;line-height:1.8;color:${MAIL.ink2}">${e(link)}<br>
        <a href="${e(REQUESTS_URL)}" dir="ltr" style="color:${MAIL.brand};font-weight:bold">${e(REQUESTS_URL)}</a></p>
      <p style="margin:24px 0 0;font-size:12px;line-height:1.8;color:${MAIL.subtle}">${e(t("mail.footer"))}</p>`,
    680,
  );
  const text = [heading, "", ...intro, "", ...textTemplateCards(locale, cards), link, REQUESTS_URL, "", t("mail.footer")].join("\n");
  return { subject, html, text };
}
