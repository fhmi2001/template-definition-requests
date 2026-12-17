import type { Metadata } from "next";
import { SettingsTabs } from "../settings-tabs";
import Link from "next/link";
import { db } from "@/server/db";
import { requireSuperAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { formatNumber } from "@/lib/format";
import { referenceText } from "@/server/requests";
import { EMAIL_KINDS } from "@/server/email/email-log";
import {
  EMAIL_PAGE_SIZE,
  EMAIL_PERIODS,
  EMAIL_RESULTS,
  EMAIL_RETENTION_DAYS,
  clientNames,
  emailPeriodWhere,
  emailWhere,
  parseEmailFilters,
  pruneEmailLogs,
  riyadhStamp,
  type EmailFilters,
  type EmailPeriod,
} from "@/server/email-report";
import { TableScroll } from "@/components/surfaces";
import { buttonClass, inputClass } from "@/components/button-styles";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("em.title") };
}

const RESULT_STYLE: Record<string, string> = {
  SENT: "bg-brand-50 text-brand-700",
  FAILED: "bg-danger-50 text-danger-700",
  SKIPPED: "bg-chip text-ink-2",
};

/**
 * تقرير الإيميلات: كل إيميل خرج من المنصة، متى ولمن ولأي عميل وكم قالباً فيه ونتيجته. للمشرف الرئيسي وحده.
 * لا يُحفظ نص الإيميل ولا رمز التحقق.
 */
export default async function EmailsReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSuperAdmin();
  const { t } = await getT();
  const sp = await searchParams;
  const f = parseEmailFilters((k) => sp[k]);
  const where = emailWhere(f);

  // قبل تطبيق الترحيل لا يوجد الجدول: تُعرض رسالة بدل صفحة خطأ
  const loaded = await (async () => {
    try {
      await pruneEmailLogs();
      const [rows, total, byKind, byClient] = await Promise.all([
        db.emailLog.findMany({ where, orderBy: { id: "desc" }, skip: (f.page - 1) * EMAIL_PAGE_SIZE, take: EMAIL_PAGE_SIZE }),
        db.emailLog.count({ where }),
        db.emailLog.groupBy({ by: ["kind", "status"], where: emailPeriodWhere(f), _count: { _all: true }, _sum: { templateCount: true } }),
        db.emailLog.groupBy({ by: ["clientId"], where: emailPeriodWhere(f), _count: { _all: true } }),
      ]);
      const names = await clientNames([...rows.map((r) => r.clientId), ...byClient.map((c) => c.clientId)]);
      return { rows, total, byKind, byClient, names };
    } catch (err) {
      console.error("[emails-report] تعذّرت قراءة تقرير الإيميلات", err);
      return null;
    }
  })();

  const qs = (patch: Partial<Record<keyof EmailFilters, string>>) => {
    const next: Record<string, string> = { period: f.period, kind: f.kind, status: f.status, client: f.client, q: f.q, page: "1", ...patch };
    return Object.entries(next)
      .filter(([k, v]) => v && !(k === "page" && v === "1") && !(k === "period" && v === "7d"))
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("&");
  };
  const href = (patch: Partial<Record<keyof EmailFilters, string>>) => {
    const q = qs(patch);
    return `/admin/settings/emails${q ? `?${q}` : ""}`;
  };
  const exportHref = `/admin/settings/emails/export.xlsx${qs({}) ? `?${qs({})}` : ""}`;

  const sum = (pred: (g: { kind: string; status: string }) => boolean, field: "count" | "templates") =>
    (loaded?.byKind ?? []).filter(pred).reduce((n, g) => n + (field === "count" ? g._count._all : (g._sum.templateCount ?? 0)), 0);
  const pages = loaded ? Math.max(1, Math.ceil(loaded.total / EMAIL_PAGE_SIZE)) : 1;
  const clients = (loaded?.byClient ?? [])
    .filter((c): c is typeof c & { clientId: string } => !!c.clientId)
    .map((c) => ({ id: c.clientId, name: loaded?.names.get(c.clientId) ?? c.clientId, n: c._count._all }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const tile = (label: string, value: number, tone: string, to: string, hint?: string) => (
    <Link href={to} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-surface px-5 py-4 hover:border-line-strong">
      <span className="text-meta font-semibold uppercase tracking-[0.08em] text-subtle">{label}</span>
      <span className={`text-[2rem] font-semibold leading-none tabular-nums ${tone}`}>{formatNumber(value)}</span>
      {hint ? <span className="text-meta text-muted">{hint}</span> : null}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-[720px] flex-col gap-1.5">
        <h1 className="text-page font-bold">{t("settings.title")}</h1>
        <p className="text-small text-muted">{t("settings.intro")}</p>
      </div>

      <SettingsTabs active="emails" />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 max-w-[720px] flex-col gap-1">
          <h2 className="text-title font-semibold">{t("em.title")}</h2>
          <p className="text-small text-muted">{t("em.intro", { n: EMAIL_RETENTION_DAYS })}</p>
        </div>
        {loaded ? (
          <a href={exportHref} className={buttonClass("outline", "sm")}>
            {t("em.export")}
          </a>
        ) : null}
      </div>

      {!loaded ? (
        <p className="rounded-2xl border border-warn-600 bg-warn-50 p-5 text-small text-warn-700">{t("em.notReady")}</p>
      ) : (
        <>
          <section className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
            {tile(t("em.tile.sent"), sum((g) => g.status === "SENT", "count"), "text-ink", href({ status: "SENT", kind: "" }), t("em.tile.templates", { n: formatNumber(sum((g) => g.status === "SENT", "templates")) }))}
            {tile(t("em.tile.failed"), sum((g) => g.status === "FAILED", "count"), sum((g) => g.status === "FAILED", "count") ? "text-danger-700" : "text-ink", href({ status: "FAILED", kind: "" }))}
            {tile(t("em.tile.skipped"), sum((g) => g.status === "SKIPPED", "count"), "text-ink", href({ status: "SKIPPED", kind: "" }))}
          </section>

          <section aria-label={t("em.byKind")} className="flex flex-wrap gap-2">
            {EMAIL_KINDS.map((k) => {
              const n = sum((g) => g.kind === k, "count");
              const active = f.kind === k;
              return (
                <Link
                  key={k}
                  href={href({ kind: active ? "" : k })}
                  aria-current={active ? "true" : undefined}
                  className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-meta ${active ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : "border-line bg-surface text-ink-2 hover:border-line-strong"}`}
                >
                  {t(`em.kind.${k}`)}
                  <span className="tabular-nums text-muted">{formatNumber(n)}</span>
                </Link>
              );
            })}
          </section>

          <form method="get" action="/admin/settings/emails" className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-surface p-4">
            <label className="flex min-w-56 flex-1 flex-col gap-1.5 text-meta font-semibold">
              {t("em.search")}
              <input name="q" defaultValue={f.q} dir="auto" placeholder={t("em.searchHint")} className={inputClass(false)} />
            </label>
            <label className="flex flex-col gap-1.5 text-meta font-semibold">
              {t("em.period")}
              <select name="period" defaultValue={f.period} className={inputClass(false)}>
                {(Object.keys(EMAIL_PERIODS) as EmailPeriod[]).map((p) => (
                  <option key={p} value={p}>
                    {t(`em.period.${p}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-meta font-semibold">
              {t("em.col.kind")}
              <select name="kind" defaultValue={f.kind} className={inputClass(false)}>
                <option value="">{t("em.any")}</option>
                {EMAIL_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`em.kind.${k}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-meta font-semibold">
              {t("col.client")}
              <select name="client" defaultValue={f.client} className={inputClass(false)}>
                <option value="">{t("em.any")}</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatNumber(c.n)})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-meta font-semibold">
              {t("em.col.result")}
              <select name="status" defaultValue={f.status} className={inputClass(false)}>
                <option value="">{t("em.any")}</option>
                {EMAIL_RESULTS.map((s) => (
                  <option key={s} value={s}>
                    {t(`em.result.${s}`)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass("primary")}>
              {t("em.apply")}
            </button>
          </form>

          <p className="text-meta text-muted">{t("em.count", { n: formatNumber(loaded.total) })}</p>

          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            {loaded.rows.length === 0 ? (
              <p className="px-5 py-10 text-center text-small text-muted">{t("em.empty")}</p>
            ) : (
              <TableScroll>
                <table className="w-full min-w-[960px] text-small">
                  <caption className="sr-only">{t("em.title")}</caption>
                  <thead className="bg-canvas-2 text-meta text-muted">
                    <tr>
                      {[t("em.col.date"), t("em.col.kind"), t("col.client"), t("em.col.to"), t("em.col.templates"), t("em.col.refs"), t("em.col.result")].map((h) => (
                        <th key={h} scope="col" className="px-4 py-2.5 text-start font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {loaded.rows.map((r) => (
                      <tr key={String(r.id)} className="border-t border-hair align-top">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-meta text-ink-2">
                          <span dir="ltr">{riyadhStamp.format(r.createdAt)}</span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{t.x(`em.kind.${r.kind}`)}</div>
                          <div dir="auto" className="mt-0.5 max-w-72 text-meta text-muted">
                            {r.subject}
                          </div>
                        </td>
                        <td dir="auto" className="px-4 py-3">
                          {r.clientId ? (
                            <Link href={href({ client: r.clientId })} className="text-brand-700 underline-offset-4 hover:underline">
                              {loaded.names.get(r.clientId) ?? "—"}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-3 text-meta text-ink-2">
                          <span dir="ltr" className="break-all">{r.toEmail}</span>
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          <div>{r.templateCount ? formatNumber(r.templateCount) : "—"}</div>
                          {r.approvedCount || r.rejectedCount ? (
                            <div className="mt-0.5 text-meta">
                              <span className="text-brand-700">{t("em.approvedN", { n: r.approvedCount })}</span>
                              {" · "}
                              <span className="text-danger-700">{t("em.rejectedN", { n: r.rejectedCount })}</span>
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex max-w-80 flex-wrap gap-x-2 gap-y-1">
                            {r.refs.length
                              ? r.refs.map((n) => (
                                  <Link key={n} dir="ltr" href={`/admin/requests?q=${referenceText(n)}`} className="font-mono text-meta text-brand-700 underline-offset-4 hover:underline">
                                    {referenceText(n)}
                                  </Link>
                                ))
                              : "—"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-full px-2.5 py-0.5 text-meta font-semibold ${RESULT_STYLE[r.status] ?? RESULT_STYLE.SKIPPED}`}>{t.x(`em.result.${r.status}`)}</span>
                          {r.error ? (
                            <div dir="ltr" className="mt-1 max-w-64 break-words font-mono text-meta text-muted">
                              {r.error}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </section>

          {pages > 1 ? (
            <nav className="flex items-center justify-between gap-3 text-small" aria-label={t("em.pages")}>
              {f.page > 1 ? <Link href={href({ page: String(f.page - 1) })} className={buttonClass("outline", "sm")}>{t("logs.prev")}</Link> : <span />}
              <span className="tabular-nums text-muted">{t("logs.pageOf", { n: f.page, total: pages })}</span>
              {f.page < pages ? <Link href={href({ page: String(f.page + 1) })} className={buttonClass("outline", "sm")}>{t("logs.next")}</Link> : <span />}
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
