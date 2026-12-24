import "server-only";
import { db } from "@/server/db";
import { makeT } from "@/i18n/translate";
import { groupErrors, reportWindow, type ErrorGroup } from "@/lib/error-report";
import { escapeHtml as e, sendEmail } from "./send";
import { MAIL, emailLayout } from "./layout";

const APP_URL = (process.env.APP_URL || "https://template.codemeld.io").replace(/\/+$/, "");
const TO = process.env.ERROR_REPORT_TO || "fahmi@deewan.sa";
const CC = (process.env.ERROR_REPORT_CC ?? "w.nabil@cequens.com").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_ROWS = 5000;

const stamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

/** يرسل تنبيه الأخطاء لفترة الـ 12 ساعة المنتهية. لا إيميل إن لم توجد أخطاء، ولا يُرسل مرتين للفترة نفسها. */
export async function sendErrorReport(now = new Date()) {
  const { from, to } = reportWindow(now);
  const already = await db.emailLog.findFirst({ where: { kind: "errors", status: "SENT", createdAt: { gte: new Date(to.getTime() - 600_000) } }, select: { id: true } });
  if (already) return { errors: 0, skipped: "already sent" };
  const rows = await db.appLog.findMany({
    where: { level: "error", createdAt: { gte: from, lt: to }, action: { notIn: ["client.window-error", "client.unhandled-rejection"] } },
    orderBy: { createdAt: "asc" },
    take: MAX_ROWS,
    select: { id: true, createdAt: true, source: true, action: true, actor: true, clientId: true, path: true, message: true, digest: true, metadata: true },
  });
  const groups = groupErrors(rows.map((r) => ({ ...r, id: String(r.id) })));
  const errors = groups.reduce((n, g) => n + g.count, 0);
  if (!errors) return { errors: 0 };
  const ids = [...new Set(groups.flatMap((g) => g.clients.map((c) => c.id)).filter((x): x is string => !!x))];
  const names = new Map<string, string>((await db.client.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((c) => [c.id, c.name] as const));
  const result = await sendEmail({ to: TO, cc: CC, ...renderErrorReport(groups, names, from, to) }, { kind: "errors" });
  return { errors, groups: groups.length, status: result.status, error: result.error };
}

/** الأسباب والحلول نفسها التي تظهر في سجل التشغيل. لا عناوين IP ولا إيميلات عملاء ولا نص رسائل. */
export function renderErrorReport(groups: ErrorGroup[], names: Map<string, string>, from: Date, to: Date) {
  const t = makeT("ar");
  const n = groups.reduce((s, g) => s + g.count, 0);
  const subject = t("mail.errors.subject", { n });
  const intro = t("mail.errors.intro", { n, from: stamp.format(from), to: stamp.format(to) });
  const logs = `${APP_URL}/admin/settings/logs`;
  const cards = groups.map((g) => {
    const rows: [string, string, boolean][] = [
      [t("logs.f.fix"), t.x(`logs.fix.${g.cause}`), false],
      [t("mail.errors.clients"), g.clients.map((c) => `${c.id ? (names.get(c.id) ?? "—") : t("mail.errors.visitor")} (${c.n})`).join("، "), false],
      [t("mail.errors.last"), stamp.format(g.last), true],
      ...(g.pages.length ? ([[t("logs.f.path"), g.pages.join("\n"), true]] as [string, string, boolean][]) : []),
      ...(g.message ? ([[t("logs.f.message"), g.message, true]] as [string, string, boolean][]) : []),
      ...(g.refs.length ? ([[t("logs.f.digest"), g.refs.join("\n"), true]] as [string, string, boolean][]) : []),
    ];
    return { title: `${t.x(`logs.cause.${g.cause}`)}`, count: g.count, rows };
  });
  const html = emailLayout(
    "ar",
    `<h1 style="margin:0 0 12px;font-size:20px">${e(t("mail.errors.heading"))}</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.8;color:${MAIL.ink2}">${e(intro)}</p>
      ${cards
        .map(
          (c) => `<div style="margin:0 0 14px;padding:16px 18px;border:1px solid ${MAIL.line};border-radius:12px">
        <p style="margin:0 0 6px;font-size:13px;font-weight:bold;color:#a11d1d">${e(t("mail.errors.count", { n: c.count }))}</p>
        <p style="margin:0 0 10px;font-size:15px;line-height:1.8;font-weight:bold">${e(c.title)}</p>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="font-size:13px;line-height:1.8">
          ${c.rows.map(([k, v, ltr]) => `<tr><td style="padding:4px 0;width:110px;vertical-align:top;color:${MAIL.muted}">${e(k)}</td><td style="padding:4px 0;vertical-align:top;word-break:break-word"><span dir="${ltr ? "ltr" : "auto"}" style="display:inline-block;white-space:pre-wrap">${e(v)}</span></td></tr>`).join("")}
        </table>
      </div>`,
        )
        .join("")}
      <p style="margin:18px 0 0;font-size:14px;line-height:1.8;color:${MAIL.ink2}">${e(t("mail.errors.link"))}<br>
        <a href="${e(logs)}" dir="ltr" style="color:${MAIL.brand};font-weight:bold">${e(logs)}</a></p>`,
    680,
  );
  const text = [t("mail.errors.heading"), "", intro, "", ...cards.flatMap((c) => [`${t("mail.errors.count", { n: c.count })}: ${c.title}`, ...c.rows.map(([k, v]) => `${k}: ${v.replace(/\n/g, "، ")}`), ""]), t("mail.errors.link"), logs].join("\n");
  return { subject, html, text };
}
