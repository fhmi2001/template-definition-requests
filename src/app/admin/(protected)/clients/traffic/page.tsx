import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { TRAFFIC_COLUMNS, type TrafficIssue } from "@/server/traffic/read";
import type { UnmatchedClient } from "@/server/traffic/apply";
import { formatDateTime, formatMonth, formatNumber } from "@/lib/format";
import { uuidSchema } from "@/lib/validation";
import { TableScroll, TextLink } from "@/components/surfaces";
import type { MessageKey } from "@/i18n/translate";
import { TrafficUploadForm } from "./upload-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("tr.title") };
}

const COLUMN_NOTES: [keyof typeof TRAFFIC_COLUMNS, MessageKey][] = [
  ["sender", "tr.col.sender"],
  ["client", "tr.col.client"],
  ["month", "tr.col.month"],
  ["sms", "tr.col.sms"],
  ["revenue", "tr.col.revenue"],
];

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const th = "px-4 py-3 font-semibold";
const td = "px-4 py-3";

export default async function TrafficPage({ searchParams }: { searchParams: Promise<{ import?: string }> }) {
  await requireAdmin();
  const { t, locale } = await getT();
  const sp = await searchParams;
  const importId = uuidSchema.safeParse(sp.import);

  const [byMonth, matchedByMonth, last] = await Promise.all([
    db.trafficRecord.groupBy({ by: ["month"], _sum: { smsCount: true, revenue: true }, _count: { _all: true }, orderBy: { month: "desc" } }),
    db.trafficRecord.groupBy({ by: ["month"], where: { clientId: { not: null } }, _sum: { smsCount: true } }),
    importId.success
      ? db.trafficImport.findUnique({
          where: { id: importId.data },
          select: { fileName: true, createdAt: true, months: true, rows: true, matchedRows: true, unmatched: true, issues: true, uploadedBy: { select: { username: true } } },
        })
      : null,
  ]);
  type MonthSum = { month: Date; _sum: { smsCount: bigint | null; revenue: unknown }; _count: { _all: number } };
  const months = byMonth as unknown as MonthSum[];
  const matched = new Map((matchedByMonth as unknown as MonthSum[]).map((m) => [m.month.toISOString(), Number(m._sum.smsCount ?? 0)]));
  const unmatched = (last?.unmatched as UnmatchedClient[] | null) ?? [];
  const issues = (last?.issues as { count: number; sample: TrafficIssue[] } | null) ?? { count: 0, sample: [] };

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-3">
        <div className="text-meta text-muted">
          <TextLink href="/admin/clients">{t("clients.title")}</TextLink> <span aria-hidden="true">/</span> {t("tr.title")}
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-page font-bold">{t("tr.heading")}</h1>
          <p className="text-sm leading-6 text-muted">{t("tr.intro")}</p>
        </div>
      </div>

      {last ? (
        <section aria-labelledby="tr-result" className="flex flex-col gap-4 rounded-2xl border border-brand-200 bg-brand-50/40 p-6">
          <div className="flex flex-col gap-1">
            <h2 id="tr-result" className="text-title font-semibold">{t("tr.result.title")}</h2>
            <p className="text-meta text-muted">
              <span dir="ltr" className="font-mono">{last.fileName}</span> · {formatDateTime(last.createdAt, locale)}
              {last.uploadedBy ? ` · ${last.uploadedBy.username}` : ""}
            </p>
          </div>
          <dl className="grid gap-4 sm:grid-cols-4">
            {(
              [
                ["tr.result.months", last.months.map((m: Date) => formatMonth(m, locale)).join("، ")],
                ["tr.result.rows", formatNumber(last.rows)],
                ["tr.result.matched", `${formatNumber(last.matchedRows)} (${pct(last.matchedRows, last.rows)}%)`],
                ["tr.result.skipped", formatNumber(issues.count)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex min-w-0 flex-col gap-1">
                <dt className="text-meta text-muted">{t(k)}</dt>
                <dd className="font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {unmatched.length ? (
            <div className="flex flex-col gap-2">
              <h3 id="tr-unmatched" className="font-semibold">{t("tr.unmatched.title", { n: formatNumber(unmatched.length) })}</h3>
              <p className="text-meta leading-6 text-muted">{t("tr.unmatched.hint")}</p>
              <TableScroll>
                <table aria-labelledby="tr-unmatched" className="w-full min-w-[640px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line bg-canvas text-start text-meta text-ink-2">
                      <th scope="col" className={th}>{t("tr.th.client")}</th>
                      <th scope="col" className={th}>{t("tr.th.senders")}</th>
                      <th scope="col" className={`${th} text-end`}>{t("tr.th.sms")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unmatched.slice(0, 50).map((u) => (
                      <tr key={u.clientName} className="border-b border-hair last:border-0">
                        <th scope="row" className={`${td} text-start font-medium`} dir="auto">{u.clientName}</th>
                        <td className={`${td} text-ink-2`} dir="ltr">{u.senders.join(", ")}</td>
                        <td className={`${td} text-end tabular-nums`}>{formatNumber(u.sms)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          ) : null}
          {issues.count ? (
            <p className="text-meta leading-6 text-muted">
              {t("tr.issues", { n: formatNumber(issues.count), rows: issues.sample.slice(0, 15).map((i) => i.row).join("، ") })}
            </p>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="tr-format" className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
        <h2 id="tr-format" className="text-title font-semibold">{t("tr.columns")}</h2>
        <TableScroll inset>
          <table aria-labelledby="tr-format" className="w-full min-w-[560px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas text-start text-meta text-ink-2">
                <th scope="col" className={th}>{t("ci.th.column")}</th>
                <th scope="col" className={th}>{t("clients.notes")}</th>
              </tr>
            </thead>
            <tbody>
              {COLUMN_NOTES.map(([k, note]) => (
                <tr key={k} className="border-b border-hair align-top last:border-0">
                  <th scope="row" className={`${td} text-start font-mono font-medium`} dir="ltr">{TRAFFIC_COLUMNS[k]}</th>
                  <td className={`${td} leading-6 text-ink-2`}>{t(note)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <ul className="flex list-disc flex-col gap-1.5 ps-5 text-meta leading-6 text-muted">
          <li>{t("tr.rule1")}</li>
          <li>{t("tr.rule2")}</li>
          <li>{t("tr.rule3")}</li>
        </ul>
      </section>

      <section aria-labelledby="tr-upload" className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
        <h2 id="tr-upload" className="text-title font-semibold">{t("tr.upload")}</h2>
        <TrafficUploadForm />
      </section>

      <section aria-labelledby="tr-months" className="flex flex-col gap-3">
        <h2 id="tr-months" className="text-title font-semibold">{t("tr.months.title")}</h2>
        {months.length ? (
          <TableScroll>
            <table aria-labelledby="tr-months" className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas text-start text-meta text-ink-2">
                  <th scope="col" className={th}>{t("tr.th.month")}</th>
                  <th scope="col" className={`${th} text-end`}>{t("tr.th.rows")}</th>
                  <th scope="col" className={`${th} text-end`}>{t("tr.th.sms")}</th>
                  <th scope="col" className={`${th} text-end`}>{t("tr.th.matchedSms")}</th>
                  <th scope="col" className={`${th} text-end`}>{t("tr.th.revenue")}</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => {
                  const sms = Number(m._sum.smsCount ?? 0);
                  const ok = matched.get(m.month.toISOString()) ?? 0;
                  return (
                    <tr key={m.month.toISOString()} className="border-b border-hair last:border-0">
                      <th scope="row" className={`${td} text-start font-medium`}>{formatMonth(m.month, locale)}</th>
                      <td className={`${td} text-end tabular-nums`}>{formatNumber(m._count._all)}</td>
                      <td className={`${td} text-end tabular-nums`}>{formatNumber(sms)}</td>
                      <td className={`${td} text-end tabular-nums`}>
                        {formatNumber(ok)} <span className="text-subtle">({pct(ok, sms)}%)</span>
                      </td>
                      <td className={`${td} text-end tabular-nums`}>{formatNumber(Math.round(Number(m._sum.revenue ?? 0)))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p className="text-sm text-muted">{t("tr.months.empty")}</p>
        )}
      </section>
    </div>
  );
}
