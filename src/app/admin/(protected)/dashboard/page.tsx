import type { Metadata } from "next";
import { CARD_SHELL, TableScroll } from "@/components/surfaces";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { uuidSchema } from "@/lib/validation";
import { buttonClass, inputClass } from "@/components/button-styles";
import { getT } from "@/i18n/server";
import { DASHBOARD_RANGES, DASHBOARD_TABS, LATE_RECEIVED_DAYS, LATE_SENT_DAYS, loadDashboard, type DashboardRange, type DashboardTab, type FlowPoint, type StageTime } from "@/server/admin-dashboard";
import { referenceText } from "@/server/requests";
import { loadTrafficCoverage } from "@/server/traffic/coverage";
import { TRAFFIC_STATUSES, formatShare, loadTrafficReport, type TrafficStatus } from "@/server/traffic/report";
import { formatDate, formatMonth, formatNumber } from "@/lib/format";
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

/** تبويبات التقارير بترتيب الأهمية. المؤشرات تبقى ظاهرة فوقها في كل تبويب. */
/* أسماء التبويبات تأتي من admin-dashboard: نفس القائمة تحكم ما يُعرض وما يُستعلم. */
const DASH_TABS = DASHBOARD_TABS;
/** ألوان حالة التسجيل في تقرير الترافيك (نفس ألوان قسم التغطية في «اليوم») */
const TR_STATUS = {
  registered: { dot: "bg-brand-600", tone: "text-brand-700", chip: "bg-brand-50 text-brand-700" },
  idle: { dot: "bg-warn-600", tone: "text-warn-700", chip: "bg-warn-50 text-warn-700" },
  outside: { dot: "bg-subtle", tone: "text-ink", chip: "bg-chip text-ink-2" },
} as const;
type DashTab = DashboardTab;

/** حلقة نسبة التبنّي: نصف القطر ومحيط الدائرة (لرسم القوس بالحركة). */
const RING_R = 50;
const RING_LEN = 2 * Math.PI * RING_R;
const pctOf0 = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** min-w-0: عنصر الشبكة أو flex له min-width:auto افتراضياً، فلا ينضغط تحت min-content ويطفح خارج عموده على الشاشات الضيّقة. */
const card = `dash-in min-w-0 ${CARD_SHELL}`;
const eyebrow = "text-meta font-semibold uppercase tracking-[0.08em] text-subtle";
/** صف رأس البطاقة. العنوان (الابن الأول) يقبل الانضغاط حتى لا يدفع min-content عمود الشبكة خارج الشاشة على الجوال. */
const cardHead = "flex items-baseline justify-between gap-3 [&>*:first-child]:min-w-0";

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

/** مخطط الأعمدة المزدوجة (الوارد مقابل المنجز): SVG من الخادم بلا مكتبات، يرافقه جدول sr-only يحمل نفس الأرقام لقارئ الشاشة. */
function FlowChart({ points, locale, labels }: { points: FlowPoint[]; locale: Locale; labels: { incoming: string; done: string; date: string; title: string } }) {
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
  // الجدول يحمل تاريخاً كاملاً: المحور يكتفي بـ«12 ديسمبر» لأن الرسم يعطي الترتيب، والجدول لا يعطيه.
  const full = new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" });
  const short = new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "short", timeZone: "Asia/Riyadh" });

  return (
    <>
    <div tabIndex={0} className="overflow-x-auto">
      {/* أرضية 820px لعرض المخطط: دونها ينضغط نصّه مع العرض (11px صارت 3.5px على جوال 390px). 820 لا 960 حتى لا يظهر تمرير على لابتوب 1280، حيث الحاوية 893px. */}
      {/* tabIndex على الحاوية: تُمرَّر أفقياً على الجوال ولا تحتوي عنصراً قابلاً للتركيز، فبدونه لا يصل مستخدم لوحة المفاتيح لبقية الأيام. والحجم بـrem لا px ليتبع إعداد حجم الخط في المتصفح. */}
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="h-auto w-full min-w-[820px]" style={{ direction: "ltr" }}>
        {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => (
          <g key={v}>
            <line x1={pad.start} x2={W - pad.end} y1={y(v)} y2={y(v)} className="stroke-hair" strokeWidth="1" />
            <text x={pad.start - 8} y={y(v) + 4} textAnchor="end" className="fill-subtle text-[0.875rem] tabular-nums">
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
              <rect x={cx - bar - 1} y={y(p.incoming)} width={bar} height={Math.max(0, pad.top + innerH - y(p.incoming))} rx="2" className="dash-bar fill-info-700" style={{ animationDelay: `${Math.min(i * 18, 600)}ms` }} />
              <rect x={cx + 1} y={y(p.done)} width={bar} height={Math.max(0, pad.top + innerH - y(p.done))} rx="2" className="dash-bar fill-brand-400" style={{ animationDelay: `${Math.min(i * 18, 600) + 60}ms` }} />
              {showValues && p.incoming ? (
                <text x={cx - bar / 2 - 1} y={y(p.incoming) - 5} textAnchor="middle" className="fill-info-700 text-[0.875rem] font-semibold tabular-nums">
                  {p.incoming}
                </text>
              ) : null}
              {showValues && p.done ? (
                <text x={cx + bar / 2 + 1} y={y(p.done) - 5} textAnchor="middle" className="fill-brand-700 text-[0.875rem] font-semibold tabular-nums">
                  {p.done}
                </text>
              ) : null}
              {i % labelEvery === 0 ? (
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-subtle text-[0.875rem]">
                  {short.format(p.label)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
    {/* البديل النصي. كان role="img" على الـSVG يعلن اسم السلسلتين فقط ولا يعطي رقماً واحداً؛ الأرقام هنا بصيغة جدول. */}
    {/* dash.x.date وdash.flow.title: نفس مفتاحَي تصدير Excel لهذا المخطط، فلا مفاتيح ترجمة جديدة. */}
    <table className="sr-only">
      <caption>{labels.title}</caption>
      <thead>
        <tr>
          <th scope="col">{labels.date}</th>
          <th scope="col">{labels.incoming}</th>
          <th scope="col">{labels.done}</th>
        </tr>
      </thead>
      <tbody>
        {points.map((p) => (
          <tr key={p.key}>
            <th scope="row">{full.format(p.label)}</th>
            <td>{p.incoming}</td>
            <td>{p.done}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </>
  );
}

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ range?: string; client?: string; tab?: string; month?: string; status?: string }> }) {
  await requireAdmin();
  const { t, locale } = await getT();
  const sp = await searchParams;
  const raw = Number(sp.range);
  const range: DashboardRange = (DASHBOARD_RANGES as readonly number[]).includes(raw) ? (raw as DashboardRange) : 30;
  const clients = await db.client.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const picked = uuidSchema.safeParse(sp.client);
  const clientId = picked.success && clients.some((c) => c.id === picked.data) ? picked.data : null;
  const tab: DashTab = (DASH_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as DashTab) : "today";
  // التبويب يُحسب قبل التحميل ليقصر الاستعلامات التي لا يقرأها غيره
  const trafficMonth = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? (sp.month as string) : null;
  const trafficStatus = (TRAFFIC_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as TrafficStatus) : null;
  const [d, traffic, report] = await Promise.all([
    loadDashboard(range, clientId, tab),
    tab === "today" ? loadTrafficCoverage() : null,
    tab === "traffic" ? loadTrafficReport(trafficMonth) : null,
  ]);
  /** رابط اللوحة مع الحفاظ على المدة والعميل والتبويب */
  const self = (r: number, tb: DashTab = tab) => `/admin/dashboard?range=${r}${clientId ? `&client=${clientId}` : ""}${tb === "today" ? "" : `&tab=${tb}`}`;

  const totalAll = d.counts.RECEIVED + d.counts.UNDER_REVIEW + d.counts.APPROVED + d.counts.REJECTED;
  const decidedMonth = d.month.approved + d.month.rejected;
  const approvalRate = decidedMonth ? Math.round((d.month.approved / decidedMonth) * 100) : null;
  const requestsHref = (s: StatusKey) => `/admin/requests?status=${s}`;
  const budgetPct = d.ai.monthlyBudgetUsd > 0 ? Math.min(100, Math.round((d.ai.monthSpendUsd / d.ai.monthlyBudgetUsd) * 100)) : null;
  const usd = (v: number) => `$${v.toFixed(v < 10 ? 2 : 0)}`;
  const varMax = Math.max(1, ...d.exceptions.varBuckets);
  const flowIncoming = d.flow.reduce((s, p) => s + p.incoming, 0);
  const flowDone = d.flow.reduce((s, p) => s + p.done, 0);
  const adoptionPct = pctOf0(d.adoption.withRequests, d.adoption.total);
  const overallRate = d.counts.APPROVED + d.counts.REJECTED ? Math.round((d.counts.APPROVED / (d.counts.APPROVED + d.counts.REJECTED)) * 100) : null;
  const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
  /** نسبة بمنزلة عشرية: نسب الترافيك صغيرة غالباً، و0% تخفي عميلاً حجمه ملايين الرسائل */
  const pct1 = (n: number, total: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  const trafficPct = traffic ? pct1(traffic.coveredSms, traffic.totalSms) : 0;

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
        <span className="block h-1.5 w-full overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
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
        <span className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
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
      <Link href={opts.href} className={`${cls} dash-lift hover:border-line-strong hover:shadow-[0_6px_20px_-12px_rgba(45,45,45,0.35)]`}>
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
        <span className="flex min-w-0 items-center gap-2.5 text-small font-semibold">
          {/* الحالة الصفرية بـ text-ink-2 (8.42:1 على bg-chip) لا text-subtle (4.23:1، أقل من حد 4.5:1 عند 13px عريض) — نفس ما تستخدمه شارة العملاء الخاملين. */}
          <span className={`inline-flex min-w-7 justify-center rounded-full px-2 py-0.5 text-meta font-semibold tabular-nums ${opts.count ? opts.tone : "bg-chip text-ink-2"}`}>{formatNumber(opts.count)}</span>
          {opts.title}
          {opts.of !== undefined ? <span className="font-normal text-subtle">{t("dash.attention.of", { n: formatNumber(opts.of) })}</span> : null}
        </span>
        {/* min-h-6 على الرابط: نصّ بلا حشو كان 20.1px، أقل من حد 24px لمساحة الهدف. */}
        {opts.count ? (
          <Link href={opts.href} className="inline-flex min-h-6 items-center text-meta font-semibold text-brand-700 underline-offset-4 hover:underline">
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
        <div className="flex flex-wrap items-center gap-2">
        <form method="get" action="/admin/dashboard" className="flex items-center gap-2">
          <input type="hidden" name="range" value={range} />
          {tab === "today" ? null : <input type="hidden" name="tab" value={tab} />}
          <label htmlFor="dash-client" className="sr-only">{t("col.client")}</label>
          <select id="dash-client" name="client" defaultValue={clientId ?? ""} className={`${inputClass(false)} !min-h-10 !w-56 !py-1.5 text-meta`}>
            <option value="">{t("dash.filter.all")}</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button type="submit" className={buttonClass("secondary", "sm")}>{t("dash.filter.apply")}</button>
        </form>
        <a href={`/admin/dashboard/export.xlsx?range=${range}${clientId ? `&client=${clientId}` : ""}`} className={buttonClass("outline", "sm")}>
          {t("dash.export")}
        </a>
        <nav aria-label={t("dash.range")} className="inline-flex rounded-xl border border-line bg-surface p-1">
          {DASHBOARD_RANGES.map((r) => (
            <Link
              key={r}
              href={self(r)}
              aria-current={r === range ? "page" : undefined}
              className={`rounded-lg px-3.5 py-1.5 text-meta font-semibold tabular-nums transition-colors ${r === range ? "bg-night text-white" : "text-muted hover:text-ink"}`}
            >
              {t("dash.rangeDays", { n: r })}
            </Link>
          ))}
        </nav>
        </div>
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

      <nav aria-label={t("dash.tabs")} className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1">
        {DASH_TABS.map((k) => {
          const on = k === tab;
          const badge = k === "today" && attentionTotal ? attentionTotal : null;
          return (
            <Link
              key={k}
              href={self(range, k)}
              scroll={false}
              aria-current={on ? "page" : undefined}
              className={`-mb-px inline-flex flex-none items-center gap-2 border-b-2 px-4 py-3 text-small font-semibold transition-colors ${
                on ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              {t(`dash.tab.${k}`)}
              {badge ? <span className="dash-pulse rounded-full bg-danger-50 px-2 py-0.5 text-meta font-semibold tabular-nums text-danger-700">{formatNumber(badge)}</span> : null}
            </Link>
          );
        })}
      </nav>

      {tab === "today" ? (
      <>
      {/* تبنّي المنصة: نسبة العملاء الذين سجّلوا قوالب من إجمالي العملاء المفعّلين */}
      <section aria-labelledby="dash-adoption" className={`${card} grid items-center gap-8 p-6 md:grid-cols-[auto_minmax(0,1fr)]`}>
        <div className="relative mx-auto size-44 flex-none">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={`${adoptionPct}%`}>
            <circle cx="60" cy="60" r={RING_R} fill="none" strokeWidth="11" className="stroke-hair" />
            <circle
              cx="60"
              cy="60"
              r={RING_R}
              fill="none"
              strokeWidth="11"
              strokeLinecap="round"
              className="dash-ring stroke-brand-600"
              style={{ "--ring-len": RING_LEN, "--ring-off": RING_LEN * (1 - adoptionPct / 100) } as CSSProperties}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <span className="text-[2.5rem] font-semibold leading-none tabular-nums tracking-tight text-brand-700" dir="ltr">{adoptionPct}%</span>
            <span className="text-meta text-muted">{t("dash.adopt.ringLabel")}</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 id="dash-adoption" className="text-title font-semibold">{t("dash.adopt.title")}</h2>
            <p className="text-meta text-muted">{t("dash.adopt.intro", { n: formatNumber(d.adoption.total) })}</p>
          </div>
          <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
            {d.adoption.withRequests ? <span className="bg-brand-600" style={{ width: `${pctOf(d.adoption.withRequests, d.adoption.total)}%` }} /> : null}
            {d.adoption.without ? <span className="bg-warn-600" style={{ width: `${pctOf(d.adoption.without, d.adoption.total)}%` }} /> : null}
          </div>
          <dl className="grid gap-4 sm:grid-cols-3">
            {([
              ["dash.adopt.with", d.adoption.withRequests, "bg-brand-600", "text-brand-700", null],
              ["dash.adopt.without", d.adoption.without, "bg-warn-600", "text-warn-700", "/admin/clients/export.xlsx?idle=1"],
              ["dash.adopt.approved", d.adoption.withApproved, "bg-brand-300", "text-ink", null],
            ] as const).map(([k, n, dot, tone, download]) => (
              <div key={k} className="flex flex-col gap-1.5">
                <dt className="flex items-center gap-2 text-meta text-muted">
                  <span className={`size-2.5 rounded-full ${dot}`} aria-hidden="true" />
                  {t(k)}
                </dt>
                <dd className="flex items-baseline gap-2.5">
                  <span className={`text-[1.75rem] font-semibold leading-none tabular-nums ${tone}`}>{formatNumber(n)}</span>
                  <span className="text-meta tabular-nums text-subtle">{pctOf(n, d.adoption.total)}%</span>
                </dd>
                {download && n ? (
                  <dd>
                    {/* min-h-6: كان 19px، أقل من حد 24px لمساحة الهدف. */}
                    <a href={download} className="inline-flex min-h-6 items-center text-meta font-semibold text-brand-700 underline-offset-4 hover:underline">
                      {t("dash.cl.idleExport")}
                    </a>
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* تغطية الترافيك: نسبة رسائل آخر شهر مرفوع التي تعود لعملاء قدّموا طلب قالب */}
      <section aria-labelledby="dash-traffic" className={`${card} flex flex-col gap-6 p-6`}>
        <div className={cardHead}>
          <div className="flex flex-col gap-1">
            <h2 id="dash-traffic" className="text-title font-semibold">{t("dash.traffic.title")}</h2>
            <p className="text-meta text-muted">
              {traffic ? t("dash.traffic.intro", { month: formatMonth(traffic.month, locale) }) : t("dash.traffic.empty")}
            </p>
          </div>
          <Link href="/admin/clients/traffic" className="inline-flex min-h-6 flex-none items-center text-meta font-semibold text-brand-700 underline-offset-4 hover:underline">
            {traffic ? t("dash.traffic.manage") : t("dash.traffic.upload")}
          </Link>
        </div>
        {traffic ? (
          <>
            <div className="grid items-center gap-8 md:grid-cols-[auto_minmax(0,1fr)]">
              <div className="relative mx-auto size-44 flex-none">
                {/* الرقم مكتوب نصاً في الوسط وفي القائمة، فالحلقة زخرفة لا تُقرأ */}
                <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
                  <circle cx="60" cy="60" r={RING_R} fill="none" strokeWidth="11" className="stroke-hair" />
                  <circle
                    cx="60"
                    cy="60"
                    r={RING_R}
                    fill="none"
                    strokeWidth="11"
                    strokeLinecap="round"
                    className="dash-ring stroke-brand-600"
                    style={{ "--ring-len": RING_LEN, "--ring-off": RING_LEN * (1 - trafficPct / 100) } as CSSProperties}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
                  <span className="text-[2.5rem] font-semibold leading-none tabular-nums tracking-tight text-brand-700" dir="ltr">{trafficPct}%</span>
                  <span className="text-meta text-muted">{t("dash.traffic.ringLabel")}</span>
                </div>
              </div>
              <div className="flex min-w-0 flex-col gap-5">
                <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
                  {traffic.coveredSms ? <span className="bg-brand-600" style={{ width: `${pct1(traffic.coveredSms, traffic.totalSms)}%` }} /> : null}
                  {traffic.idleSms ? <span className="bg-warn-600" style={{ width: `${pct1(traffic.idleSms, traffic.totalSms)}%` }} /> : null}
                  {traffic.unmatchedSms ? <span className="bg-subtle" style={{ width: `${pct1(traffic.unmatchedSms, traffic.totalSms)}%` }} /> : null}
                </div>
                <dl className="grid gap-4 sm:grid-cols-3">
                  {([
                    ["dash.traffic.covered", traffic.coveredSms, traffic.clients.covered, "bg-brand-600", "text-brand-700"],
                    ["dash.traffic.idle", traffic.idleSms, traffic.clients.idle, "bg-warn-600", "text-warn-700"],
                    ["dash.traffic.unmatched", traffic.unmatchedSms, traffic.clients.unmatched, "bg-subtle", "text-ink"],
                  ] as const).map(([k, sms, n, dot, tone]) => (
                    <div key={k} className="flex min-w-0 flex-col gap-1.5">
                      <dt className="flex items-center gap-2 text-meta text-muted">
                        <span className={`size-2.5 flex-none rounded-full ${dot}`} aria-hidden="true" />
                        {t(k)}
                      </dt>
                      <dd className="flex items-baseline gap-2.5">
                        <span className={`text-[1.75rem] font-semibold leading-none tabular-nums ${tone}`}>{pct1(sms, traffic.totalSms)}%</span>
                      </dd>
                      <dd className="text-meta tabular-nums text-subtle">
                        {t("dash.traffic.detail", { n: formatNumber(n) })}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-meta leading-6 text-muted">
                  {t("dash.traffic.compare", { pct: trafficPct, clients: pct1(traffic.clients.covered, traffic.clients.total) })}
                </p>
              </div>
            </div>
            {traffic.sectors.length ? (
              <div className="flex flex-col gap-4 border-t border-hair pt-5">
                <div className="flex flex-col gap-1">
                  <h3 id="dash-traffic-sectors" className="font-semibold">{t("dash.sector.title")}</h3>
                  <p className="text-meta text-muted">{t("dash.sector.intro")}</p>
                </div>
                <ul aria-labelledby="dash-traffic-sectors" className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {traffic.sectors.map((sec) => {
                    // ثلاثة أجزاء متتالية على الحلقة: سجّل ثم لم يسجّل ثم خارج المنصة
                    const parts = [
                      { v: sec.registered, cls: "stroke-brand-600" },
                      { v: sec.idle, cls: "stroke-warn-600" },
                      { v: sec.outside, cls: "stroke-subtle" },
                    ];
                    let at = 0;
                    return (
                      <li key={sec.sector} className="flex min-w-0 flex-col items-center gap-3 rounded-2xl border border-hair bg-canvas p-5">
                        <span className="font-semibold">{t(`dash.sector.${sec.sector}`)}</span>
                        <div className="relative size-32 flex-none">
                          {/* الحلقة زخرفة: الأرقام مكتوبة نصاً في الوسط وتحتها */}
                          <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
                            <circle cx="60" cy="60" r={RING_R} fill="none" strokeWidth="12" className="stroke-hair" />
                            {parts.map((part, i) => {
                              const len = (RING_LEN * part.v) / 100;
                              const off = at;
                              at += len;
                              return part.v > 0 ? (
                                <circle
                                  key={i}
                                  cx="60"
                                  cy="60"
                                  r={RING_R}
                                  fill="none"
                                  strokeWidth="12"
                                  className={part.cls}
                                  strokeDasharray={`${Math.max(len - 1.5, 0.5)} ${RING_LEN}`}
                                  strokeDashoffset={-off}
                                />
                              ) : null;
                            })}
                          </svg>
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
                            <span className="text-[1.75rem] font-semibold leading-none tabular-nums text-brand-700" dir="ltr">{sec.registered}%</span>
                            <span className="text-meta text-muted">{t("dash.sector.registered")}</span>
                          </div>
                        </div>
                        <dl className="flex w-full flex-col gap-1 text-meta">
                          {([
                            ["dash.traffic.covered", sec.registered, "bg-brand-600"],
                            ["dash.traffic.idle", sec.idle, "bg-warn-600"],
                            ["dash.traffic.unmatched", sec.outside, "bg-subtle"],
                          ] as const).map(([k, v, dot]) => (
                            <div key={k} className="flex items-center justify-between gap-2">
                              <dt className="flex min-w-0 items-center gap-2 text-muted">
                                <span className={`size-2 flex-none rounded-full ${dot}`} aria-hidden="true" />
                                {t(k)}
                              </dt>
                              <dd className="tabular-nums text-ink-2">{v}%</dd>
                            </div>
                          ))}
                        </dl>
                        <p className="text-center text-meta leading-6 text-subtle">
                          {t("dash.sector.clients", { n: formatNumber(sec.registeredClients), total: formatNumber(sec.clients) })}
                          <br />
                          {t("dash.sector.share", { pct: sec.shareOfTotal })}
                        </p>
                      </li>
                    );
                  })}
                </ul>
                {traffic.unknownSectorShare > 0 ? (
                  <p className="text-meta text-subtle">{t("dash.sector.unknown", { pct: traffic.unknownSectorShare })}</p>
                ) : null}
              </div>
            ) : null}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6 border-t border-hair pt-5 lg:grid-cols-2">
              {([
                ["dash-traffic-top-covered", "dash.traffic.topCovered", traffic.topCovered],
                ["dash-traffic-top", "dash.traffic.topTitle", traffic.topIdle],
              ] as const).map(([id, title, list]) => (
                <div key={id} className="flex min-w-0 flex-col gap-2">
                  <h3 id={id} className="font-semibold">{t(title)}</h3>
                  {list.length ? (
                    <ol aria-labelledby={id} className="flex flex-col">
                      {list.map((c, i) => (
                        <li key={`${c.clientId ?? ""}${c.name}`} className="flex items-center justify-between gap-3 border-t border-hair px-2 py-2.5 text-small first:border-t-0">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className="w-5 flex-none text-meta tabular-nums text-subtle">{i + 1}</span>
                            {c.clientId ? (
                              <Link href={`/admin/clients/${c.clientId}`} className="truncate font-medium hover:underline" dir="auto">{c.name}</Link>
                            ) : (
                              <span className="truncate" dir="auto">
                                {c.name} <span className="text-meta text-subtle">({t("dash.traffic.notOnPlatform")})</span>
                              </span>
                            )}
                          </span>
                          <span className="flex-none text-meta tabular-nums text-ink-2">{formatShare(Math.round((c.sms / traffic.totalSms) * 10000) / 100)}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-meta text-muted">—</p>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : null}
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* 2) ما يحتاج تصرفاً */}
        <section aria-labelledby="dash-attention" className={`${card} flex flex-col gap-5 p-6`}>
          <div className={cardHead}>
            <h2 id="dash-attention" className="text-title font-semibold">{t("dash.attention.title")}</h2>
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
          <div className={cardHead}>
            <h2 id="dash-status" className="text-title font-semibold">{t("dash.status.title")}</h2>
            <span className="text-meta tabular-nums text-muted">{t("dash.status.total", { n: formatNumber(totalAll) })}</span>
          </div>
          <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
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
      </>
      ) : null}

      {tab === "traffic" ? (
        <section aria-labelledby="dash-tr-title" className="flex flex-col gap-6">
          {report ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <h2 id="dash-tr-title" className="text-title font-semibold">{t("dash.tr.title")}</h2>
                  <p className="text-meta text-muted">{t("dash.tr.intro", { month: formatMonth(report.month, locale) })}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <form method="get" action="/admin/dashboard" className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="tab" value="traffic" />
                    <input type="hidden" name="range" value={range} />
                    <label htmlFor="dash-tr-month" className="sr-only">{t("tr.th.month")}</label>
                    <select id="dash-tr-month" name="month" defaultValue={report.month.toISOString().slice(0, 7)} className={`${inputClass(false)} !min-h-10 !w-44 !py-1.5 text-meta`}>
                      {report.months.map((m) => (
                        <option key={m.toISOString()} value={m.toISOString().slice(0, 7)}>{formatMonth(m, locale)}</option>
                      ))}
                    </select>
                    <label htmlFor="dash-tr-status" className="sr-only">{t("dash.tr.col.status")}</label>
                    <select id="dash-tr-status" name="status" defaultValue={trafficStatus ?? ""} className={`${inputClass(false)} !min-h-10 !w-44 !py-1.5 text-meta`}>
                      <option value="">{t("dash.tr.allStatuses")}</option>
                      {TRAFFIC_STATUSES.map((k) => (
                        <option key={k} value={k}>{t(`dash.tr.st.${k}`)}</option>
                      ))}
                    </select>
                    <button type="submit" className={buttonClass("secondary", "sm")}>{t("dash.filter.apply")}</button>
                  </form>
                  <a
                    href={`/admin/dashboard/traffic.xlsx?month=${report.month.toISOString().slice(0, 7)}${trafficStatus ? `&status=${trafficStatus}` : ""}`}
                    className={buttonClass("outline", "sm")}
                  >
                    {t("dash.export")}
                  </a>
                </div>
              </div>

              <dl className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
                {TRAFFIC_STATUSES.map((k) => (
                  <div key={k} className={`${card} flex flex-col gap-1.5 p-5`}>
                    <dt className="flex items-center gap-2 text-meta text-muted">
                      <span className={`size-2.5 flex-none rounded-full ${TR_STATUS[k].dot}`} aria-hidden="true" />
                      {t(`dash.tr.st.${k}`)}
                    </dt>
                    <dd className={`text-[1.75rem] font-semibold leading-none tabular-nums ${TR_STATUS[k].tone}`}>{report.shares[k]}%</dd>
                    <dd className="text-meta text-subtle">{t("dash.tr.clientsN", { n: formatNumber(report.counts[k]) })}</dd>
                  </div>
                ))}
              </dl>

              {(() => {
                const rows = trafficStatus ? report.rows.filter((r) => r.status === trafficStatus) : report.rows;
                const num = (n: number) => (n ? formatNumber(n) : <span className="text-subtle">—</span>);
                const th = "px-4 py-3 font-semibold";
                const td = "px-4 py-3";
                return rows.length ? (
                  <TableScroll>
                    <table aria-labelledby="dash-tr-title" className="w-full min-w-[860px] border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-line bg-canvas text-start text-meta text-ink-2">
                          <th scope="col" className={`${th} w-12`}>#</th>
                          <th scope="col" className={th}>{t("tr.th.client")}</th>
                          <th scope="col" className={`${th} text-end`}>{t("dash.tr.col.share")}</th>
                          <th scope="col" className={th}>{t("dash.tr.col.status")}</th>
                          <th scope="col" className={`${th} text-end`}>{t("dash.tr.col.total")}</th>
                          <th scope="col" className={`${th} text-end`}>{t("rv.RECEIVED")}</th>
                          <th scope="col" className={`${th} text-end`}>{t("rv.UNDER_REVIEW")}</th>
                          <th scope="col" className={`${th} text-end`}>{t("rv.APPROVED")}</th>
                          <th scope="col" className={`${th} text-end`}>{t("rv.REJECTED")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.key} className="border-b border-hair last:border-0">
                            <td className={`${td} tabular-nums text-subtle`}>{report.rows.indexOf(r) + 1}</td>
                            <th scope="row" className={`${td} text-start font-medium`}>
                              {r.clientId ? (
                                <Link href={`/admin/clients/${r.clientId}`} className="hover:underline" dir="auto">{r.name}</Link>
                              ) : (
                                <span dir="auto">{r.name}</span>
                              )}
                            </th>
                            <td className={`${td} text-end tabular-nums`} dir="ltr">{formatShare(r.share)}</td>
                            <td className={td}>
                              <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-meta font-semibold ${TR_STATUS[r.status].chip}`}>{t(`dash.tr.st.${r.status}`)}</span>
                            </td>
                            <td className={`${td} text-end font-semibold tabular-nums`}>{num(r.total)}</td>
                            <td className={`${td} text-end tabular-nums`}>{num(r.received)}</td>
                            <td className={`${td} text-end tabular-nums`}>{num(r.sent)}</td>
                            <td className={`${td} text-end tabular-nums`}>{num(r.approved)}</td>
                            <td className={`${td} text-end tabular-nums`}>{num(r.rejected)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableScroll>
                ) : (
                  <p className="text-sm text-muted">{t("dash.tr.noRows")}</p>
                );
              })()}
            </>
          ) : (
            <div className={`${card} flex flex-col items-start gap-3 p-6`}>
              <h2 id="dash-tr-title" className="text-title font-semibold">{t("dash.tr.title")}</h2>
              <p className="text-small text-muted">{t("dash.traffic.empty")}</p>
              <Link href="/admin/clients/traffic" className={buttonClass("secondary", "sm")}>{t("dash.traffic.upload")}</Link>
            </div>
          )}
        </section>
      ) : null}

      {tab === "performance" ? (
      <>
      {/* 3-ب) حركة الطلبات */}
      <section aria-labelledby="dash-flow" className={`${card} flex flex-col gap-5 p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="dash-flow" className="text-title font-semibold">{t("dash.flow.title")}</h2>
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
        <FlowChart points={d.flow} locale={locale} labels={{ incoming: t("dash.flow.incoming"), done: t("dash.flow.done"), date: t("dash.x.date"), title: t("dash.flow.title") }} />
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
            <h2 id="dash-cycle" className="text-title font-semibold">{t("dash.cycle.title")}</h2>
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
                <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
                  <span className="bg-info-700" style={{ width: `${sentShare}%` }} />
                  <span className="bg-warn-600" style={{ width: `${100 - sentShare}%` }} />
                </div>
                <p className="text-meta text-muted">{t("dash.cycle.share", { us: sentShare, provider: 100 - sentShare })}</p>
              </div>
            ) : null}
          </>
        )}
      </section>
      </>
      ) : null}

      {tab === "rejection" ? (
      <>
      {/* ── المرحلة الثانية ── */}
      <div className="flex flex-col gap-1.5 pt-2">
        <span className={eyebrow}>{t("dash.rangeNote", { n: range })}</span>
        <h2 className="text-[1.375rem] font-semibold tracking-tight">{t("dash.rej.title")}</h2>
      </div>

      {/* 5) تحليل الرفض */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
        <section aria-labelledby="dash-reasons" className={`${card} flex flex-col gap-4 p-6`}>
          <div className={cardHead}>
            <h3 id="dash-reasons" className="text-title font-semibold">{t("dash.rej.reasons")}</h3>
            <span className="text-meta tabular-nums text-muted">{t("dash.rej.summary", { r: formatNumber(d.rejection.total), n: formatNumber(d.rejection.decided), p: pctOf(d.rejection.total, d.rejection.decided) })}</span>
          </div>
          {d.rejection.reasons.length ? (
            <ul className="flex flex-col">
              {d.rejection.reasons.map((r) => (
                <li key={r.key} className="flex items-start justify-between gap-4 border-t border-hair px-2 py-3 first:border-t-0">
                  <span dir="auto" className="min-w-0 text-small leading-6 text-ink-2">{r.key === "—" ? t("dash.rej.noReason") : r.key}</span>
                  <span className="flex-none rounded-full bg-danger-50 px-2.5 py-0.5 text-meta font-semibold tabular-nums text-danger-700">{formatNumber(r.n)}</span>
                </li>
              ))}
            </ul>
          ) : empty}
        </section>

        <section aria-labelledby="dash-rej-clients" className={`${card} flex flex-col gap-4 p-6`}>
          <div className={cardHead}>
            <h3 id="dash-rej-clients" className="text-title font-semibold">{t("dash.rej.clients")}</h3>
            <span className="text-meta text-muted">{t("dash.rej.clientsHint")}</span>
          </div>
          {d.rejection.clients.length ? <ul className="flex flex-col">{d.rejection.clients.map((c) => splitRow(c, c.name))}</ul> : empty}
        </section>

        <section aria-labelledby="dash-rej-type" className={`${card} flex flex-col gap-4 p-6`}>
          <h3 id="dash-rej-type" className="text-title font-semibold">{t("dash.rej.bySenderType")}</h3>
          {d.rejection.bySenderType.length ? <ul className="flex flex-col">{d.rejection.bySenderType.map((s) => splitRow(s, <span dir="ltr">{s.key}</span>))}</ul> : empty}
        </section>

        <section aria-labelledby="dash-rej-customer" className={`${card} flex flex-col gap-4 p-6`}>
          <h3 id="dash-rej-customer" className="text-title font-semibold">{t("dash.rej.byCustomerType")}</h3>
          {d.rejection.byCustomerType.length ? <ul className="flex flex-col">{d.rejection.byCustomerType.map((s) => splitRow(s, <span dir="ltr">{s.key}</span>))}</ul> : empty}
        </section>
      </div>
      </>
      ) : null}

      {tab === "clients" ? (
      <>
      {/* 6) العملاء والمرسلون */}
      <div className="flex flex-col gap-1.5 pt-2">
        <span className={eyebrow}>{t("dash.rangeNote", { n: range })}</span>
        <h2 className="text-[1.375rem] font-semibold tracking-tight">{t("dash.cl.title")}</h2>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
        <section aria-labelledby="dash-top-clients" className={`${card} flex flex-col gap-4 p-6`}>
          <div className={cardHead}>
            <h3 id="dash-top-clients" className="text-title font-semibold">{t("dash.cl.top")}</h3>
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
          <h3 id="dash-top-senders" className="text-title font-semibold">{t("dash.cl.senders")}</h3>
          {d.senders.length ? (
            <ul className="flex flex-col">
              {d.senders.map((s) => barRow({ key: s.key, label: <span dir="ltr" className="font-mono text-id">{s.key}</span>, value: s.n, max: d.senders[0].n, tone: "bg-brand-400" }))}
            </ul>
          ) : empty}
        </section>

        <section aria-labelledby="dash-method" className={`${card} flex flex-col gap-5 p-6`}>
          <div className={cardHead}>
            <h3 id="dash-method" className="text-title font-semibold">{t("dash.cl.method")}</h3>
            <span className="text-meta tabular-nums text-muted">{t("dash.status.total", { n: formatNumber(methodTotal) })}</span>
          </div>
          {methodTotal ? (
            <>
              <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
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
          <div className={cardHead}>
            <h3 id="dash-idle" className="flex items-center gap-2.5 text-title font-semibold">
              {t("dash.cl.idle")}
              <span className="flex-none rounded-full bg-chip px-2.5 py-0.5 text-meta font-semibold tabular-nums text-ink-2">{formatNumber(d.clients.idleCount)}</span>
            </h3>
            {d.clients.idleCount ? (
              <a href="/admin/clients/export.xlsx?idle=1" className={buttonClass("outline", "sm")}>
                {t("dash.cl.idleExport")}
              </a>
            ) : null}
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
      </>
      ) : null}

      {tab === "team" ? (
      <>
      {/* 7) نشاط فريق الإدارة */}
      <div className="flex flex-col gap-1.5 pt-2">
        <span className={eyebrow}>{t("dash.rangeNote", { n: range })}</span>
        <h2 className="text-[1.375rem] font-semibold tracking-tight">{t("dash.team.title")}</h2>
      </div>

      {/* tabIndex=0: الجدول أوسع من الحاوية على الشاشات الضيّقة (640px داخل 356px على جوال)، ولا يحتوي عنصراً قابلاً للتركيز، فبدونه لا يستطيع مستخدم لوحة المفاتيح الوصول للأعمدة الأخيرة. <section> مع aria-label هو region ضمنياً. */}
      <section aria-label={t("dash.team.title")} tabIndex={0} className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[640px] border-collapse text-small">
          <thead className="text-meta text-subtle">
            <tr>
              {[t("dash.team.admin"), t("rv.UNDER_REVIEW"), t("rv.APPROVED"), t("rv.REJECTED"), t("dash.team.uploads"), t("dash.team.total")].map((h, i) => (
                <th key={h} className={`border-b border-line px-5 py-3 font-semibold uppercase tracking-[0.06em] ${i ? "text-end" : "text-start"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.team.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-muted">{t("dash.empty")}</td>
              </tr>
            ) : null}
            {d.team.map((m) => (
              <tr key={m.id} className="border-b border-hair last:border-b-0">
                <td className="px-5 py-3 font-semibold">{m.name}</td>
                <td className="px-5 py-3 text-end tabular-nums text-warn-700">{formatNumber(m.sent)}</td>
                <td className="px-5 py-3 text-end tabular-nums text-brand-700">{formatNumber(m.approved)}</td>
                <td className="px-5 py-3 text-end tabular-nums text-danger-700">{formatNumber(m.rejected)}</td>
                <td className="px-5 py-3 text-end tabular-nums">{formatNumber(m.uploads)}</td>
                <td className="px-5 py-3 text-end font-semibold tabular-nums">{formatNumber(m.sent + m.approved + m.rejected + m.uploads)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      </>
      ) : null}

      {tab === "compliance" ? (
      <>
      {/* ── المرحلة الثالثة ── */}
      <div className="flex flex-col gap-1.5 pt-2">
        <span className={eyebrow}>{t("dash.rangeNote", { n: range })}</span>
        <h2 className="text-[1.375rem] font-semibold tracking-tight">{t("dash.exc.title")}</h2>
      </div>

      {/* 8) الاستثناءات والامتثال */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
        <section aria-labelledby="dash-exc" className={`${card} flex flex-col gap-4 p-6`}>
          <div className={cardHead}>
            <h3 id="dash-exc" className="text-title font-semibold">{t("dash.exc.used")}</h3>
            <span className="text-meta tabular-nums text-muted">{t("dash.exc.summary", { n: formatNumber(d.exceptions.requests), p: pctOf(d.exceptions.requests, d.incomingInRange) })}</span>
          </div>
          {d.exceptions.counts.length ? (
            <ul className="flex flex-col">
              {d.exceptions.counts.map((e) => barRow({ key: e.key, label: t.x(`exception.${e.key}`), value: e.n, max: d.exceptions.counts[0].n, tone: "bg-warn-600" }))}
            </ul>
          ) : empty}
          {d.exceptions.clients.length ? (
            <div className="flex flex-col gap-2 border-t border-hair pt-4">
              <span className={eyebrow}>{t("dash.exc.clients")}</span>
              <ul className="flex flex-col">
                {d.exceptions.clients.map((c) => (
                  <li key={c.id}>
                    <Link href={`/admin/clients/${c.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-small hover:bg-canvas-2">
                      <span className="min-w-0 truncate">{c.name}</span>
                      <span className="flex-none font-semibold tabular-nums">{formatNumber(c.n)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="dash-vars" className={`${card} flex flex-col gap-4 p-6`}>
          <div className="flex flex-col gap-1">
            <h3 id="dash-vars" className="text-title font-semibold">{t("dash.exc.varsTitle")}</h3>
            <p className="text-meta text-muted">{t("dash.exc.varsHint")}</p>
          </div>
          {d.incomingInRange ? (
            <div className="flex h-44 items-end gap-3 px-1 pt-6">
              {/* بلا role="img": الأعداد وتسميات الفئات مكتوبة نصاً هنا، وrole="img" كان يحجبها عن قارئ الشاشة ويستبدلها بالعنوان. القسم مُسمّى بـ aria-labelledby. */}
              {d.exceptions.varBuckets.map((n, i) => (
                <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                  <span className="text-meta font-semibold tabular-nums text-ink-2">{formatNumber(n)}</span>
                  <span className={`dash-grow-y w-full rounded-t-md ${i > 2 ? "bg-warn-600" : "bg-night"}`} style={{ animationDelay: `${i * 60}ms`, height: `${Math.max(n ? 3 : 0, (n / varMax) * 100)}%` }} />
                  <span className="text-meta tabular-nums text-subtle" dir="ltr">{i === 6 ? "6+" : i}</span>
                </div>
              ))}
            </div>
          ) : empty}
        </section>
      </div>
      </>
      ) : null}

      {tab === "ai" ? (
      <>
      {/* 9) الذكاء الاصطناعي */}
      <div className="flex flex-col gap-1.5 pt-2">
        <span className={eyebrow}>{t(clientId ? "dash.ai.allClients" : "dash.rangeNote", { n: range })}</span>
        <h2 className="text-[1.375rem] font-semibold tracking-tight">{t("dash.ai.title")}</h2>
      </div>

      <section aria-label={t("dash.ai.title")} className={`${card} flex flex-col`}>
        <div className="grid divide-y divide-hair sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x rtl:lg:divide-x-reverse">
          {([
            [t("dash.ai.checks"), formatNumber(d.ai.checks), t("dash.ai.flaggedHint", { n: formatNumber(d.ai.flagged) }), "text-ink"],
            [t("dash.ai.errors"), `${pctOf(d.ai.errors, d.ai.checks)}%`, t("dash.ai.errorsHint", { n: formatNumber(d.ai.errors) }), d.ai.errors ? "text-danger-700" : "text-ink"],
            [t("dash.ai.latency"), d.ai.meanLatencyMs === null ? "—" : `${(d.ai.meanLatencyMs / 1000).toFixed(1)}s`, t("dash.ai.latencyHint"), "text-ink"],
            [t("dash.ai.cost"), usd(d.ai.costUsd), t("dash.rangeNote", { n: range }), "text-ink"],
          ] as const).map(([label, value, hint, tone]) => (
            <div key={label} className="flex flex-col gap-2 px-6 py-5">
              <span className={eyebrow}>{label}</span>
              <span className={`text-[1.75rem] font-semibold leading-none tabular-nums tracking-tight ${tone}`} dir="ltr">{value}</span>
              <span className="text-meta text-muted">{hint}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2 border-t border-hair px-6 py-5">
          <div className="flex items-baseline justify-between gap-3 text-small">
            <span className="font-semibold">{t("dash.ai.monthSpend")}</span>
            <span className="tabular-nums text-muted" dir="ltr">
              {usd(d.ai.monthSpendUsd)} / {d.ai.monthlyBudgetUsd > 0 ? usd(d.ai.monthlyBudgetUsd) : "∞"}
            </span>
          </div>
          {budgetPct !== null ? (
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-hair dash-grow-x" aria-hidden="true">
              <span className={`block h-full rounded-full ${budgetPct >= 90 ? "bg-danger-600" : budgetPct >= 70 ? "bg-warn-600" : "bg-brand-400"}`} style={{ width: `${Math.max(1, budgetPct)}%` }} />
            </div>
          ) : null}
          {!d.ai.enabled ? <p className="text-meta text-warn-700">{t("dash.ai.disabled")}</p> : null}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 border-t border-hair p-6 lg:grid-cols-2">
          <div className="flex flex-col gap-3">
            <span className={eyebrow}>{t("dash.ai.topFlags")}</span>
            {d.ai.flags.length ? <ul className="flex flex-col">{d.ai.flags.map((f) => barRow({ key: f.key, label: t.x(`ai.flag.${f.key}`), value: f.n, max: d.ai.flags[0].n, tone: "bg-info-700" }))}</ul> : empty}
          </div>
          <div className="flex flex-col gap-3">
            <span className={eyebrow}>{t("dash.ai.errorKinds")}</span>
            {d.ai.errorKinds.length ? <ul className="flex flex-col">{d.ai.errorKinds.map((e) => barRow({ key: e.key, label: <span dir="ltr" className="font-mono text-meta">{e.key}</span>, value: e.n, max: d.ai.errorKinds[0].n, tone: "bg-danger-600" }))}</ul> : <p className="px-2 py-6 text-small text-muted">{t("dash.ai.noErrors")}</p>}
          </div>
        </div>
      </section>
      </>
      ) : null}
    </div>
  );
}
