import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { DASHBOARD_RANGES, LATE_RECEIVED_DAYS, LATE_SENT_DAYS, loadDashboard, type DashboardRange, type FlowPoint, type StageTime } from "@/server/admin-dashboard";
import { referenceText } from "@/server/requests";
import { formatDate, formatNumber } from "@/lib/format";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("dash.title") };
}

/** ألوان الحالات: نفس دلالات المنصة (مستلم أزرق، مُرسل كهرماني، مقبول أخضر، مرفوض أحمر). */
const STATUS = {
  RECEIVED: { dot: "bg-info-700", text: "text-info-700" },
  UNDER_REVIEW: { dot: "bg-warn-600", text: "text-warn-700" },
  APPROVED: { dot: "bg-brand-600", text: "text-brand-700" },
  REJECTED: { dot: "bg-danger-600", text: "text-danger-700" },
} as const;
type StatusKey = keyof typeof STATUS;

const card = "rounded-2xl border border-line bg-white";
const eyebrow = "text-meta font-semibold uppercase tracking-[0.08em] text-subtle";

/** مدة بالأيام بصيغة مقروءة: أقل من يوم تُعرض بالساعات. */
function duration(days: number | null, t: (k: "dash.unit.hours" | "dash.unit.days", p: { n: string }) => string) {
  if (days === null) return "—";
  if (days < 1) return t("dash.unit.hours", { n: (days * 24).toFixed(days * 24 < 10 ? 1 : 0) });
  return t("dash.unit.days", { n: days.toFixed(days < 10 ? 1 : 0) });
}

/** نسبة التغيّر عن الشهر السابق. */
function delta(now: number, prev: number) {
  if (prev === 0) return null;
  return Math.round(((now - prev) / prev) * 100);
}

/** مخطط الأعمدة المزدوجة (الوارد مقابل المنجز): SVG من الخادم، بلا مكتبات، ويقرأه قارئ الشاشة من الجدول المرافق. */
function FlowChart({ points, locale, labels }: { points: FlowPoint[]; locale: Locale; labels: { incoming: string; done: string } }) {
  const W = 960;
  const H = 240;
  const pad = { top: 20, bottom: 28, start: 36, end: 8 };
  const max = Math.max(1, ...points.map((p) => Math.max(p.incoming, p.done)));
  // سقف المحور: أقرب رقم «نظيف» فوق القيمة العليا
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => max / s <= 4) ?? Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step;
  const innerW = W - pad.start - pad.end;
  const innerH = H - pad.top - pad.bottom;
  const slot = innerW / points.length;
  // عرض العمود يتناسب مع عدد الأيام: عريض في 7 أيام، ونحيل في 30
  const bar = Math.max(2, Math.min(44, slot * 0.3));
  const showValues = points.length <= 10;
  const y = (v: number) => pad.top + innerH - (v / top) * innerH;
  const labelEvery = Math.ceil(points.length / 8);
  const short = new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "short", timeZone: "Asia/Riyadh" });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${labels.incoming} / ${labels.done}`} className="h-auto w-full" style={{ direction: "ltr" }}>
      {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => (
        <g key={v}>
          <line x1={pad.start} x2={W - pad.end} y1={y(v)} y2={y(v)} className="stroke-hair" strokeWidth="1" />
          <text x={pad.start - 8} y={y(v) + 4} textAnchor="end" className="fill-subtle text-[11px] tabular-nums">
            {v}
          </text>
        </g>
      ))}
      {points.map((p, i) => {
        const cx = pad.start + slot * i + slot / 2;
        return (
          <g key={p.key}>
            <title>{`${short.format(p.label)} · ${labels.incoming}: ${p.incoming} · ${labels.done}: ${p.done}`}</title>
            <rect x={cx - slot / 2} y={pad.top} width={slot} height={innerH} fill="transparent" />
            <rect x={cx - bar - 1} y={y(p.incoming)} width={bar} height={Math.max(0, pad.top + innerH - y(p.incoming))} rx="2" className="fill-info-700" />
            <rect x={cx + 1} y={y(p.done)} width={bar} height={Math.max(0, pad.top + innerH - y(p.done))} rx="2" className="fill-brand-400" />
            {showValues && p.incoming ? (
              <text x={cx - bar / 2 - 1} y={y(p.incoming) - 5} textAnchor="middle" className="fill-info-700 text-[11px] font-semibold tabular-nums">
                {p.incoming}
              </text>
            ) : null}
            {showValues && p.done ? (
              <text x={cx + bar / 2 + 1} y={y(p.done) - 5} textAnchor="middle" className="fill-brand-700 text-[11px] font-semibold tabular-nums">
                {p.done}
              </text>
            ) : null}
            {i % labelEvery === 0 ? (
              <text x={cx} y={H - 8} textAnchor="middle" className="fill-subtle text-[11px]">
                {short.format(p.label)}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await requireAdmin();
  const { t, locale } = await getT();
  const raw = Number((await searchParams).range);
  const range: DashboardRange = (DASHBOARD_RANGES as readonly number[]).includes(raw) ? (raw as DashboardRange) : 30;
  const d = await loadDashboard(range);

  const totalAll = d.counts.RECEIVED + d.counts.UNDER_REVIEW + d.counts.APPROVED + d.counts.REJECTED;
  const decidedMonth = d.month.approved + d.month.rejected;
  const approvalRate = decidedMonth ? Math.round((d.month.approved / decidedMonth) * 100) : null;
  const requestsHref = (s: StatusKey) => `/admin/requests?status=${s}`;
  const flowIncoming = d.flow.reduce((s, p) => s + p.incoming, 0);
  const flowDone = d.flow.reduce((s, p) => s + p.done, 0);
  const overallRate = d.counts.APPROVED + d.counts.REJECTED ? Math.round((d.counts.APPROVED / (d.counts.APPROVED + d.counts.REJECTED)) * 100) : null;
  const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

  /** صف بشريط أفقي: التسمية، الشريط بنسبة القيمة إلى الأعلى، ثم الرقم. */
  const barRow = (opts: { key: string; label: ReactNode; value: number; max: number; meta?: ReactNode; tone?: string; href?: string }) => {
    const inner = (
      <>
        <span className="flex items-baseline justify-between gap-3 text-small">
          <span className="min-w-0 truncate">{opts.label}</span>
          <span className="flex flex-none items-baseline gap-3 tabular-nums">
            {opts.meta ? <span className="text-meta text-subtle">{opts.meta}</span> : null}
            <span className="min-w-8 text-end font-semibold">{formatNumber(opts.value)}</span>
          </span>
        </span>
        <span className="block h-1.5 w-full overflow-hidden rounded-full bg-hair" aria-hidden="true">
          <span className={`block h-full rounded-full ${opts.tone ?? "bg-night"}`} style={{ width: `${Math.max(2, (opts.value / Math.max(1, opts.max)) * 100)}%` }} />
        </span>
      </>
    );
    return (
      <li key={opts.key}>
        {opts.href ? (
          <Link href={opts.href} className="flex flex-col gap-1.5 rounded-lg px-2 py-2 hover:bg-canvas-2">{inner}</Link>
        ) : (
          <div className="flex flex-col gap-1.5 px-2 py-2">{inner}</div>
        )}
      </li>
    );
  };
  /** صف مقبول/مرفوض: شريط مقسوم ونسبة الرفض. */
  const splitRow = (s: { key: string; approved: number; rejected: number }, label: ReactNode) => {
    const n = s.approved + s.rejected;
    return (
      <li key={s.key} className="flex flex-col gap-1.5 px-2 py-2">
        <span className="flex items-baseline justify-between gap-3 text-small">
          <span className="min-w-0 truncate">{label}</span>
          <span className="flex flex-none items-baseline gap-3 tabular-nums">
            <span className="text-meta text-subtle">{t("dash.rej.ofDecided", { r: formatNumber(s.rejected), n: formatNumber(n) })}</span>
            <span className={`min-w-10 text-end font-semibold ${s.rejected ? "text-danger-700" : "text-brand-700"}`}>{pctOf(s.rejected, n)}%</span>
          </span>
        </span>
        <span className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-hair" aria-hidden="true">
          {s.approved ? <span className="bg-brand-400" style={{ width: `${(s.approved / n) * 100}%` }} /> : null}
          {s.rejected ? <span className="bg-danger-600" style={{ width: `${(s.rejected / n) * 100}%` }} /> : null}
        </span>
      </li>
    );
  };
  const empty = <p className="px-2 py-6 text-small text-muted">{t("dash.empty")}</p>;
  const methodTotal = d.method.manual + d.method.excel + d.method.admin;

  const attentionTotal = d.attention.lateReceived.count + d.attention.lateSent.count + d.attention.failedEmails.count;

  const kpi = (opts: { label: string; value: ReactNode; hint?: ReactNode; href?: string; tone?: string; accent?: string }) => {
    const body = (
      <>
        <span className={`absolute inset-y-4 start-0 w-[3px] rounded-full ${opts.accent ?? "bg-line-strong"}`} aria-hidden="true" />
        <span className={eyebrow}>{opts.label}</span>
        <span className={`text-[2.25rem] font-semibold leading-none tabular-nums tracking-tight ${opts.tone ?? "text-ink"}`}>{opts.value}</span>
        <span className="min-h-5 text-meta text-muted">{opts.hint}</span>
      </>
    );
    const cls = `relative flex flex-col gap-3 ${card} px-5 py-4 ps-6`;
    return opts.href ? (
      <Link href={opts.href} className={`${cls} transition-shadow hover:border-line-strong hover:shadow-[0_6px_20px_-12px_rgba(45,45,45,0.35)]`}>
        {body}
      </Link>
    ) : (
      <div className={cls}>{body}</div>
    );
  };

  const change = (now: number, prev: number, goodWhenUp: boolean) => {
    const p = delta(now, prev);
    if (p === null) return <span className="text-subtle">{t("dash.noPrev")}</span>;
    const up = p > 0;
    const tone = p === 0 ? "text-subtle" : up === goodWhenUp ? "text-brand-700" : "text-danger-700";
    return (
      <span className={`tabular-nums ${tone}`} dir="ltr">
        {up ? "▲" : p < 0 ? "▼" : "•"} {Math.abs(p)}%
      </span>
    );
  };

  const attentionBlock = (opts: { title: string; count: number; of?: number; href: string; items: { id: string; referenceNo: number | null; clientName: string; senderName: string; since: Date | null }[]; tone: string }) => (
    <li className="flex flex-col gap-2 border-t border-hair py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5 text-small font-semibold">
          <span className={`inline-flex min-w-7 justify-center rounded-full px-2 py-0.5 text-meta font-bold tabular-nums ${opts.count ? opts.tone : "bg-chip text-subtle"}`}>{formatNumber(opts.count)}</span>
          {opts.title}
          {opts.of !== undefined ? <span className="font-normal text-subtle">{t("dash.attention.of", { n: formatNumber(opts.of) })}</span> : null}
        </span>
        {opts.count ? (
          <Link href={opts.href} className="text-meta font-semibold text-brand-700 underline-offset-4 hover:underline">
            {t("dash.viewAll")}
          </Link>
        ) : null}
      </div>
      {opts.items.length ? (
        <ul className="flex flex-col">
          {opts.items.map((r) => (
            <li key={`${opts.title}-${r.id}`}>
              <Link href={`/admin/requests/${r.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-small hover:bg-canvas-2">
                <span className="flex min-w-0 items-center gap-3">
                  <span dir="ltr" className="flex-none font-mono text-meta text-ink-2">{referenceText(r.referenceNo)}</span>
                  <span className="truncate text-muted">{r.clientName}</span>
                </span>
                <span className="flex-none text-meta tabular-nums text-subtle">{formatDate(r.since, locale)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );

  const stage = (label: string, owner: string, s: StageTime, tone: string) => (
    <div className="flex flex-1 flex-col gap-2 px-5 py-4">
      <span className={eyebrow}>{label}</span>
      <span className={`text-[1.75rem] font-semibold leading-none tabular-nums tracking-tight ${tone}`}>{duration(s.median, t)}</span>
      <span className="text-meta text-muted">
        {t("dash.cycle.mean")}: <span className="tabular-nums">{duration(s.mean, t)}</span> · {owner}
      </span>
    </div>
  );
  const sentShare = d.cycle.toSent.median !== null && d.cycle.toDecision.median !== null && d.cycle.toSent.median + d.cycle.toDecision.median > 0
    ? Math.round((d.cycle.toSent.median / (d.cycle.toSent.median + d.cycle.toDecision.median)) * 100)
    : null;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className={eyebrow}>{formatDate(d.now, locale)}</span>
          <h1 className="text-page font-bold tracking-tight sm:text-display">{t("dash.title")}</h1>
          <p className="text-small text-muted">{t("dash.intro")}</p>
        </div>
        <nav aria-label={t("dash.range")} className="inline-flex rounded-xl border border-line bg-white p-1">
          {DASHBOARD_RANGES.map((r) => (
            <Link
              key={r}
              href={`/admin/dashboard?range=${r}`}
              aria-current={r === range ? "page" : undefined}
              className={`rounded-lg px-3.5 py-1.5 text-meta font-semibold tabular-nums transition-colors ${r === range ? "bg-night text-white" : "text-muted hover:text-ink"}`}
            >
              {t("dash.rangeDays", { n: r })}
            </Link>
          ))}
        </nav>
      </header>

      {/* 1) المؤشرات */}
      <section aria-label={t("dash.kpis")} className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpi({ label: t("dash.kpi.received"), value: formatNumber(d.counts.RECEIVED), hint: t("dash.kpi.receivedHint"), href: requestsHref("RECEIVED"), accent: STATUS.RECEIVED.dot })}
        {kpi({ label: t("dash.kpi.sent"), value: formatNumber(d.counts.UNDER_REVIEW), hint: t("dash.kpi.sentHint"), href: requestsHref("UNDER_REVIEW"), accent: STATUS.UNDER_REVIEW.dot })}
        {kpi({
          label: t("dash.kpi.decided"),
          value: (
            <>
              <span className="text-brand-700">{formatNumber(d.month.approved)}</span>
              <span className="mx-1.5 text-[1.25rem] font-normal text-line-strong">/</span>
              <span className="text-danger-700">{formatNumber(d.month.rejected)}</span>
            </>
          ),
          hint: t("dash.kpi.decidedHint"),
          accent: STATUS.APPROVED.dot,
        })}
        {kpi({ label: t("dash.kpi.rate"), value: approvalRate === null ? "—" : `${approvalRate}%`, hint: t("dash.kpi.rateHint"), accent: "bg-brand-300" })}
        {kpi({
          label: t("dash.kpi.oldest"),
          value: d.oldestPending ? t("dash.unit.days", { n: String(d.oldestPending.days) }) : "—",
          hint: t("dash.kpi.oldestHint"),
          href: d.oldestPending ? `/admin/requests/${d.oldestPending.id}` : undefined,
          tone: d.oldestPending && d.oldestPending.days > LATE_SENT_DAYS ? "text-danger-700" : "text-ink",
          accent: d.oldestPending && d.oldestPending.days > LATE_SENT_DAYS ? "bg-danger-600" : "bg-line-strong",
        })}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* 2) ما يحتاج تصرفاً */}
        <section aria-labelledby="dash-attention" className={`${card} flex flex-col gap-5 p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="dash-attention" className="text-title font-bold">{t("dash.attention.title")}</h2>
            <span className="text-meta text-muted">{attentionTotal ? t("dash.attention.total", { n: formatNumber(attentionTotal) }) : t("dash.attention.clear")}</span>
          </div>
          <ul className="flex flex-col">
            {attentionBlock({ title: t("dash.attention.lateReceived", { n: LATE_RECEIVED_DAYS }), count: d.attention.lateReceived.count, of: d.counts.RECEIVED, href: requestsHref("RECEIVED"), items: d.attention.lateReceived.items, tone: "bg-info-50 text-info-700" })}
            {attentionBlock({ title: t("dash.attention.lateSent", { n: LATE_SENT_DAYS }), count: d.attention.lateSent.count, of: d.counts.UNDER_REVIEW, href: requestsHref("UNDER_REVIEW"), items: d.attention.lateSent.items, tone: "bg-warn-50 text-warn-700" })}
            {attentionBlock({ title: t("dash.attention.failedEmails"), count: d.attention.failedEmails.count, href: "/admin/requests", items: d.attention.failedEmails.items, tone: "bg-danger-50 text-danger-700" })}
          </ul>
        </section>

        {/* 3-أ) توزيع الحالات */}
        <section aria-labelledby="dash-status" className={`${card} flex flex-col gap-5 p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="dash-status" className="text-title font-bold">{t("dash.status.title")}</h2>
            <span className="text-meta tabular-nums text-muted">{t("dash.status.total", { n: formatNumber(totalAll) })}</span>
          </div>
          <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-hair" aria-hidden="true">
            {(Object.keys(STATUS) as StatusKey[]).map((s) => (d.counts[s] ? <span key={s} className={STATUS[s].dot} style={{ width: `${(d.counts[s] / Math.max(1, totalAll)) * 100}%` }} /> : null))}
          </div>
          <ul className="flex flex-col">
            {(Object.keys(STATUS) as StatusKey[]).map((s) => (
              <li key={s} className="border-t border-hair first:border-t-0">
                <Link href={requestsHref(s)} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-small hover:bg-canvas-2">
                  <span className="flex items-center gap-2.5">
                    <span className={`size-2.5 rounded-full ${STATUS[s].dot}`} aria-hidden="true" />
                    {t(`rv.${s}`)}
                  </span>
                  <span className="flex items-baseline gap-3 tabular-nums">
                    <span className="text-meta text-subtle">{totalAll ? Math.round((d.counts[s] / totalAll) * 100) : 0}%</span>
                    <span className="min-w-12 text-end font-semibold">{formatNumber(d.counts[s])}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <dl className="mt-auto grid grid-cols-2 gap-4 border-t border-hair pt-5">
            <div className="flex flex-col gap-1">
              <dt className={eyebrow}>{t("dash.status.overallRate")}</dt>
              <dd className="text-[1.5rem] font-semibold leading-none tabular-nums text-brand-700">{overallRate === null ? "—" : `${overallRate}%`}</dd>
              <dd className="text-meta text-muted">{t("dash.status.overallRateHint")}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className={eyebrow}>{t("dash.status.dailyAvg")}</dt>
              <dd className="text-[1.5rem] font-semibold leading-none tabular-nums">{(d.incomingInRange / range).toFixed(1)}</dd>
              <dd className="text-meta text-muted">{t("dash.status.dailyAvgHint", { n: range })}</dd>
            </div>
          </dl>
        </section>
      </div>

      {/* 3-ب) حركة الطلبات */}
      <section aria-labelledby="dash-flow" className={`${card} flex flex-col gap-5 p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="dash-flow" className="text-title font-bold">{t("dash.flow.title")}</h2>
            <p className="text-meta text-muted">{t(range === 90 ? "dash.flow.weekly" : "dash.flow.daily", { n: range })}</p>
          </div>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-small">
            <div className="flex items-center gap-2.5">
              <span className="size-2.5 rounded-sm bg-info-700" aria-hidden="true" />
              <dt className="text-muted">{t("dash.flow.incoming")}</dt>
              <dd className="font-semibold tabular-nums">{formatNumber(flowIncoming)}</dd>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="size-2.5 rounded-sm bg-brand-400" aria-hidden="true" />
              <dt className="text-muted">{t("dash.flow.done")}</dt>
              <dd className="font-semibold tabular-nums">{formatNumber(flowDone)}</dd>
            </div>
            <div className="flex items-center gap-2.5">
              <dt className="text-muted">{t("dash.flow.net")}</dt>
              <dd className={`font-semibold tabular-nums ${flowIncoming > flowDone ? "text-warn-700" : "text-brand-700"}`} dir="ltr">
                {flowIncoming - flowDone > 0 ? "+" : ""}
                {formatNumber(flowIncoming - flowDone)}
              </dd>
            </div>
          </dl>
        </div>
        <FlowChart points={d.flow} locale={locale} labels={{ incoming: t("dash.flow.incoming"), done: t("dash.flow.done") }} />
        <dl className="grid gap-3 border-t border-hair pt-5 sm:grid-cols-3">
          {([
            ["dash.month.incoming", d.month.incoming, d.prevMonth.incoming, true],
            ["dash.month.approved", d.month.approved, d.prevMonth.approved, true],
            ["dash.month.rejected", d.month.rejected, d.prevMonth.rejected, false],
          ] as const).map(([k, nowV, prevV, goodUp]) => (
            <div key={k} className="flex flex-col gap-1">
              <dt className={eyebrow}>{t(k)}</dt>
              <dd className="flex items-baseline gap-3">
                <span className="text-[1.5rem] font-semibold leading-none tabular-nums">{formatNumber(nowV)}</span>
                <span className="text-meta">{change(nowV, prevV, goodUp)}</span>
                <span className="text-meta text-subtle">{t("dash.month.prev", { n: formatNumber(prevV) })}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* 4) زمن الإنجاز */}
      <section aria-labelledby="dash-cycle" className={`${card} flex flex-col`}>
        <div className="flex flex-wrap items-baseline justify-between gap-3 px-6 pt-6">
          <div className="flex flex-col gap-1">
            <h2 id="dash-cycle" className="text-title font-bold">{t("dash.cycle.title")}</h2>
            <p className="text-meta text-muted">{t("dash.cycle.intro", { n: formatNumber(d.cycle.total.n), days: range })}</p>
          </div>
          <span className="text-meta text-subtle">{t("dash.cycle.medianNote")}</span>
        </div>
        {d.cycle.total.n === 0 ? (
          <p className="px-6 py-8 text-small text-muted">{t("dash.cycle.empty")}</p>
        ) : (
          <>
            <div className="mt-2 flex flex-col divide-y divide-hair sm:flex-row sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
              {stage(t("dash.cycle.toSent"), t("dash.cycle.ownerUs"), d.cycle.toSent, STATUS.RECEIVED.text)}
              {stage(t("dash.cycle.toDecision"), t("dash.cycle.ownerProvider"), d.cycle.toDecision, STATUS.UNDER_REVIEW.text)}
              {stage(t("dash.cycle.total"), t("dash.cycle.ownerClient"), d.cycle.total, "text-ink")}
            </div>
            {sentShare !== null ? (
              <div className="flex flex-col gap-2 border-t border-hair px-6 py-5">
                <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-hair" aria-hidden="true">
                  <span className="bg-info-700" style={{ width: `${sentShare}%` }} />
                  <span className="bg-warn-600" style={{ width: `${100 - sentShare}%` }} />
                </div>
                <p className="text-meta text-muted">{t("dash.cycle.share", { us: sentShare, provider: 100 - sentShare })}</p>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* ── المرحلة الثانية ── */}
      <div className="flex flex-col gap-1.5 pt-2">
        <span className={eyebrow}>{t("dash.rangeNote", { n: range })}</span>
        <h2 className="text-[1.375rem] font-bold tracking-tight">{t("dash.rej.title")}</h2>
      </div>

      {/* 5) تحليل الرفض */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="dash-reasons" className={`${card} flex flex-col gap-4 p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="dash-reasons" className="text-title font-bold">{t("dash.rej.reasons")}</h3>
            <span className="text-meta tabular-nums text-muted">{t("dash.rej.summary", { r: formatNumber(d.rejection.total), n: formatNumber(d.rejection.decided), p: pctOf(d.rejection.total, d.rejection.decided) })}</span>
          </div>
          {d.rejection.reasons.length ? (
            <ul className="flex flex-col">
              {d.rejection.reasons.map((r) => (
                <li key={r.key} className="flex items-start justify-between gap-4 border-t border-hair px-2 py-3 first:border-t-0">
                  <span dir="auto" className="min-w-0 text-small leading-6 text-ink-2">{r.key === "—" ? t("dash.rej.noReason") : r.key}</span>
                  <span className="flex-none rounded-full bg-danger-50 px-2.5 py-0.5 text-meta font-bold tabular-nums text-danger-700">{formatNumber(r.n)}</span>
                </li>
              ))}
            </ul>
          ) : empty}
        </section>

        <section aria-labelledby="dash-rej-clients" className={`${card} flex flex-col gap-4 p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="dash-rej-clients" className="text-title font-bold">{t("dash.rej.clients")}</h3>
            <span className="text-meta text-muted">{t("dash.rej.clientsHint")}</span>
          </div>
          {d.rejection.clients.length ? <ul className="flex flex-col">{d.rejection.clients.map((c) => splitRow(c, c.name))}</ul> : empty}
        </section>

        <section aria-labelledby="dash-rej-type" className={`${card} flex flex-col gap-4 p-6`}>
          <h3 id="dash-rej-type" className="text-title font-bold">{t("dash.rej.bySenderType")}</h3>
          {d.rejection.bySenderType.length ? <ul className="flex flex-col">{d.rejection.bySenderType.map((s) => splitRow(s, <span dir="ltr">{s.key}</span>))}</ul> : empty}
        </section>

        <section aria-labelledby="dash-rej-customer" className={`${card} flex flex-col gap-4 p-6`}>
          <h3 id="dash-rej-customer" className="text-title font-bold">{t("dash.rej.byCustomerType")}</h3>
          {d.rejection.byCustomerType.length ? <ul className="flex flex-col">{d.rejection.byCustomerType.map((s) => splitRow(s, <span dir="ltr">{s.key}</span>))}</ul> : empty}
        </section>
      </div>

      {/* 6) العملاء والمرسلون */}
      <div className="flex flex-col gap-1.5 pt-2">
        <span className={eyebrow}>{t("dash.rangeNote", { n: range })}</span>
        <h2 className="text-[1.375rem] font-bold tracking-tight">{t("dash.cl.title")}</h2>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="dash-top-clients" className={`${card} flex flex-col gap-4 p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="dash-top-clients" className="text-title font-bold">{t("dash.cl.top")}</h3>
            <span className="text-meta tabular-nums text-muted">{t("dash.cl.active", { n: formatNumber(d.clients.activeInRange) })}</span>
          </div>
          {d.clients.top.length ? (
            <ul className="flex flex-col">
              {d.clients.top.map((c) =>
                barRow({
                  key: c.id,
                  label: c.name,
                  value: c.n,
                  max: d.clients.top[0].n,
                  meta: c.approvalRate === null ? t("dash.cl.noDecision") : t("dash.cl.approval", { p: Math.round(c.approvalRate * 100) }),
                  tone: "bg-info-700",
                  href: `/admin/clients/${c.id}`,
                }),
              )}
            </ul>
          ) : empty}
        </section>

        <section aria-labelledby="dash-top-senders" className={`${card} flex flex-col gap-4 p-6`}>
          <h3 id="dash-top-senders" className="text-title font-bold">{t("dash.cl.senders")}</h3>
          {d.senders.length ? (
            <ul className="flex flex-col">
              {d.senders.map((s) => barRow({ key: s.key, label: <span dir="ltr" className="font-mono text-id">{s.key}</span>, value: s.n, max: d.senders[0].n, tone: "bg-brand-400" }))}
            </ul>
          ) : empty}
        </section>

        <section aria-labelledby="dash-method" className={`${card} flex flex-col gap-5 p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="dash-method" className="text-title font-bold">{t("dash.cl.method")}</h3>
            <span className="text-meta tabular-nums text-muted">{t("dash.status.total", { n: formatNumber(methodTotal) })}</span>
          </div>
          {methodTotal ? (
            <>
              <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-hair" aria-hidden="true">
                {d.method.manual ? <span className="bg-info-700" style={{ width: `${(d.method.manual / methodTotal) * 100}%` }} /> : null}
                {d.method.excel ? <span className="bg-brand-400" style={{ width: `${(d.method.excel / methodTotal) * 100}%` }} /> : null}
                {d.method.admin ? <span className="bg-warn-600" style={{ width: `${(d.method.admin / methodTotal) * 100}%` }} /> : null}
              </div>
              <ul className="flex flex-col">
                {([
                  ["dash.cl.manual", d.method.manual, "bg-info-700"],
                  ["dash.cl.excel", d.method.excel, "bg-brand-400"],
                  ["dash.cl.admin", d.method.admin, "bg-warn-600"],
                ] as const).map(([k, n, dot]) => (
                  <li key={k} className="flex items-center justify-between gap-3 border-t border-hair px-2 py-2.5 text-small first:border-t-0">
                    <span className="flex items-center gap-2.5">
                      <span className={`size-2.5 rounded-full ${dot}`} aria-hidden="true" />
                      {t(k)}
                    </span>
                    <span className="flex items-baseline gap-3 tabular-nums">
                      <span className="text-meta text-subtle">{pctOf(n, methodTotal)}%</span>
                      <span className="min-w-12 text-end font-semibold">{formatNumber(n)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : empty}
        </section>

        <section aria-labelledby="dash-idle" className={`${card} flex flex-col gap-4 p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="dash-idle" className="text-title font-bold">{t("dash.cl.idle")}</h3>
            <span className="rounded-full bg-chip px-2.5 py-0.5 text-meta font-bold tabular-nums text-ink-2">{formatNumber(d.clients.idleCount)}</span>
          </div>
          <p className="text-meta text-muted">{t("dash.cl.idleHint")}</p>
          {d.clients.idle.length ? (
            <ul className="flex flex-col">
              {d.clients.idle.map((c) => (
                <li key={c.id} className="border-t border-hair first:border-t-0">
                  <Link href={`/admin/clients/${c.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-small hover:bg-canvas-2">
                    <span className="min-w-0 truncate">{c.name}</span>
                    <span className="flex-none text-meta tabular-nums text-subtle">{formatDate(c.createdAt, locale)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : empty}
        </section>
      </div>
    </div>
  );
}
