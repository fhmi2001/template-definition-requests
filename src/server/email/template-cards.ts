import "server-only";
import type { ReviewStatus } from "@/generated/prisma/enums";
import { dirOf, type Locale } from "@/i18n/config";
import { makeT } from "@/i18n/translate";
import { senderTypeDisplay } from "@/lib/sender-types";
import { composeMessage, markTokens } from "@/lib/template-rules";
import { escapeHtml as e } from "./send";
import { MAIL } from "./layout";

/** One template in a multi-template email (Excel summary, twice-daily status digests). */
export type TemplateCard = {
  ref: string;
  authorityRef?: string | null;
  status?: ReviewStatus | null;
  reason?: string | null;
  senderName: string;
  senderType: string | null;
  templateName: string | null;
  templateDescription: string | null;
  content: string | null;
  signature?: string | null;
};

export const STATUS_COLOR: Record<ReviewStatus, [string, string]> = {
  RECEIVED: ["#e3eef9", "#1d4f86"],
  UNDER_REVIEW: ["#fdf3dc", "#8a5a00"],
  APPROVED: ["#e8f5ed", "#1a6a3f"],
  REJECTED: ["#fbe7e5", "#a3261b"],
};

const messageOf = (c: TemplateCard) => markTokens(composeMessage((c.content ?? "").replace(/\s+$/, ""), c.signature ?? null));

/** HTML card per template: numbers and status on top, then the fields, the message and (when rejected) the reason. */
export function renderTemplateCards(locale: Locale, cards: TemplateCard[]) {
  const t = makeT(locale);
  const align = dirOf(locale) === "rtl" ? "right" : "left";
  const td = `padding:6px 0;border-top:1px solid ${MAIL.hair};vertical-align:top;text-align:${align}`;
  return cards
    .map((c) => {
      const badge = c.status
        ? `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${STATUS_COLOR[c.status][0]};color:${STATUS_COLOR[c.status][1]};font-size:12px;font-weight:bold">${e(t(`rv.${c.status}`))}</span>`
        : "";
      const rows: [string, string, boolean][] = [
        [t("col.senderName"), c.senderName, true],
        [t("mail.bulk.type"), c.senderType ? senderTypeDisplay(t, c.senderType) : "—", false],
        [t("template.name"), c.templateName ?? "—", false],
        [t("template.description"), c.templateDescription ?? "—", false],
      ];
      const reason =
        c.status === "REJECTED" && c.reason
          ? `<div style="margin:10px 0 0;padding:10px 12px;border-radius:10px;background:#fbe7e5;color:#7a1d14">
          <div style="font-size:12px;font-weight:bold;margin-bottom:4px">${e(t("mail.reason"))}</div>
          <div dir="auto" style="font-size:14px;line-height:1.8;white-space:pre-wrap;text-align:start">${e(c.reason)}</div>
        </div>`
          : "";
      return `<div style="margin:0 0 14px;padding:14px 16px;border:1px solid ${MAIL.line};border-radius:12px">
        <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:6px"><tr>
          <td style="text-align:${align};color:${MAIL.ink2}"><span dir="ltr" style="font-family:Consolas,monospace;font-weight:bold">${e(c.ref)}</span>${
            c.authorityRef
              ? ` <span style="color:${MAIL.muted};font-size:13px">· ${e(t("authorityRef.label"))} <span dir="ltr" style="font-family:Consolas,monospace;color:${MAIL.ink2}">${e(c.authorityRef)}</span></span>`
              : ""
          }</td>
          <td style="text-align:${align === "right" ? "left" : "right"}">${badge}</td>
        </tr></table>
        <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px">
          ${rows
            .map(
              ([l, v, ltr]) =>
                `<tr><td style="${td};color:${MAIL.muted};width:32%">${e(l)}</td><td ${ltr ? 'dir="ltr"' : 'dir="auto"'} style="${td};white-space:pre-wrap">${e(v)}</td></tr>`,
            )
            .join("")}
        </table>
        <div style="margin:8px 0 0;font-size:12px;color:${MAIL.muted}">${e(t("content.title"))}</div>
        <div dir="auto" style="margin:4px 0 0;padding:10px 12px;border-radius:10px;border:1px solid #b4dfc5;font-size:14px;line-height:1.8;white-space:pre-wrap;text-align:start">${e(messageOf(c) || "—")}</div>
        ${reason}
      </div>`;
    })
    .join("\n");
}

/** Plain-text version of the cards. */
export function textTemplateCards(locale: Locale, cards: TemplateCard[]) {
  const t = makeT(locale);
  return cards.flatMap((c) => [
    `${c.ref}${c.authorityRef ? ` · ${t("authorityRef.label")} ${c.authorityRef}` : ""}${c.status ? ` · ${t(`rv.${c.status}`)}` : ""}`,
    `${t("col.senderName")}: ${c.senderName}`,
    `${t("template.name")}: ${c.templateName ?? "—"}`,
    `${t("template.description")}: ${c.templateDescription ?? "—"}`,
    `${t("content.title")}: ${messageOf(c) || "—"}`,
    ...(c.status === "REJECTED" && c.reason ? [`${t("mail.reason")}: ${c.reason}`] : []),
    "",
  ]);
}
