import type { Metadata } from "next";
import { CARD_SHELL } from "@/components/surfaces";
import Link from "next/link";
import { getT } from "@/i18n/server";
import { db } from "@/server/db";
import { requireSuperAdmin } from "@/server/auth/dal";
import { getAiSettings, publicAiSettings } from "@/server/ai/settings";
import { monthSpendUsd } from "@/server/ai/check";
import { formatDateTime, formatNumber } from "@/lib/format";
import { AiSettingsForm } from "./ai-form";
import { SmsSection } from "./sms-section";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("settings.title") };
}

const card = `${CARD_SHELL} p-5`;
const th = "px-3 py-2 text-start text-meta font-semibold text-muted";
const td = "px-3 py-2.5 text-small tabular-nums";

const riyadhDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(d);

/** الإعدادات: الربط مع Claude، وتقارير فحوصات الرسائل وتكلفتها. للمشرف الرئيسي وحده. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireSuperAdmin();
  const tab = (await searchParams).tab === "sms" ? "sms" : "claude";
  const { t, locale } = await getT();
  const settings = await getAiSettings();
  const pub = publicAiSettings(settings);

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [rows, recent, spent] = await Promise.all([
    db.aiCheck.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true, status: true, kind: true, inputTokens: true, outputTokens: true, costUsd: true }, orderBy: { createdAt: "desc" }, take: 20000 }),
    db.aiCheck.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    monthSpendUsd(),
  ]);
  const reqs = await db.templateRequest.findMany({
    where: { id: { in: recent.map((r) => r.requestId).filter((x): x is string => !!x) } },
    select: { id: true, referenceNo: true, senderName: true },
  });
  const reqById = new Map<string, { senderName: string; referenceNo: number | null }>(reqs.map((r: { id: string; senderName: string; referenceNo: number | null }) => [r.id, r]));

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const month = rows.filter((r) => r.createdAt >= monthStart);
  const sum = (a: typeof rows, k: "inputTokens" | "outputTokens") => a.reduce((n, r) => n + r[k], 0);
  const count = (a: typeof rows, st: string) => a.filter((r) => r.status === st).length;

  const byDay = new Map<string, { n: number; flagged: number; err: number; usd: number }>();
  for (const r of rows) {
    const k = riyadhDay(r.createdAt);
    const d = byDay.get(k) ?? { n: 0, flagged: 0, err: 0, usd: 0 };
    d.n++;
    if (r.status === "flagged") d.flagged++;
    if (r.status === "error") d.err++;
    d.usd += Number(r.costUsd);
    byDay.set(k, d);
  }
  const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 14);

  const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;
  const sar = (n: number) => `${(n * settings.usdToSar).toFixed(2)} ${t("ai.sar")}`;
  const pct = settings.monthlyBudgetUsd > 0 ? Math.min(100, (spent / settings.monthlyBudgetUsd) * 100) : null;

  const stat = (label: string, value: string, sub?: string) => (
    <div className={card}>
      <p className="text-meta text-muted">{label}</p>
      <p className="mt-1 text-title font-semibold tabular-nums">{value}</p>
      {sub ? <p className="text-meta text-muted tabular-nums">{sub}</p> : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-[720px] flex-col gap-1.5">
        <h1 className="text-page font-bold">{t("settings.title")}</h1>
        <p className="text-small text-muted">{t("settings.intro")}</p>
      </div>

      <nav aria-label={t("settings.title")} className="flex gap-1 border-b border-line">
        {([["claude", t("settings.tab.claude")], ["sms", t("settings.tab.sms")]] as const).map(([k, label]) => (
          <Link
            key={k}
            href={`/admin/settings?tab=${k}`}
            aria-current={tab === k ? "page" : undefined}
            className={`-mb-px min-h-11 border-b-2 px-4 py-2.5 text-small ${tab === k ? "border-brand-600 font-semibold text-brand-700" : "border-transparent text-muted hover:text-ink"}`}
          >
            {label}
          </Link>
        ))}
        {/* سجل التشغيل: صفحة مستقلة ضمن الإعدادات */}
        <Link href="/admin/settings/logs" className="-mb-px min-h-11 border-b-2 border-transparent px-4 py-2.5 text-small text-muted hover:text-ink">
          {t("logs.title")}
        </Link>
        {/* تقرير الإيميلات: صفحة مستقلة ضمن الإعدادات */}
        <Link href="/admin/settings/emails" className="-mb-px min-h-11 border-b-2 border-transparent px-4 py-2.5 text-small text-muted hover:text-ink">
          {t("em.title")}
        </Link>
      </nav>

      {tab === "sms" ? (
        <SmsSection />
      ) : (
        <>
      <section aria-labelledby="ai-title" className={`${card} flex flex-col gap-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ai-title" className="text-title font-semibold">{t("ai.title")}</h2>
          <span className={`rounded-full px-3 py-1 text-meta font-semibold ${pub.enabled && pub.tokenMasked ? "bg-brand-50 text-brand-700" : "bg-chip text-muted"}`}>
            {pub.enabled && pub.tokenMasked ? t("ai.state.on") : t("ai.state.off")}
          </span>
        </div>
        <p className="max-w-[760px] text-small text-muted">{t("ai.intro")}</p>
        <AiSettingsForm s={pub} />
      </section>

      <section aria-labelledby="rep-title" className="flex flex-col gap-4">
        <h2 id="rep-title" className="text-title font-semibold">{t("ai.report.title")}</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stat(t("ai.report.checks"), formatNumber(month.length), t("ai.report.flagged", { n: formatNumber(count(month, "flagged")) }))}
          {stat(t("ai.report.cost"), usd(spent), sar(spent))}
          {stat(t("ai.report.tokens"), formatNumber(sum(month, "inputTokens") + sum(month, "outputTokens")), `${formatNumber(sum(month, "inputTokens"))} / ${formatNumber(sum(month, "outputTokens"))}`)}
          {stat(t("ai.report.errors"), formatNumber(count(month, "error")))}
        </div>
        {pct !== null ? (
          <div className={card}>
            <div className="flex items-center justify-between text-small">
              <span>{t("ai.report.budget", { used: usd(spent), max: usd(settings.monthlyBudgetUsd) })}</span>
              <span className="tabular-nums">{pct.toFixed(0)}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-chip" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full ${pct >= 90 ? "bg-danger-600" : "bg-brand-600"}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-2">
          {/* tabIndex=0: الجدول أوسع من حاويته على الشاشات الضيّقة ولا يحتوي عنصراً قابلاً للتركيز، فبدونه لا يستطيع مستخدم لوحة المفاتيح تمريره لرؤية الأعمدة الأخيرة. */}
          <div tabIndex={0} className={`${card} overflow-x-auto p-0`}>
            <h3 className="px-5 pt-4 text-small font-semibold">{t("ai.report.daily")}</h3>
            <table className="mt-2 w-full">
              <thead>
                <tr className="border-b border-hair">
                  <th className={th}>{t("ai.report.day")}</th>
                  <th className={th}>{t("ai.report.checks")}</th>
                  <th className={th}>{t("ai.report.flaggedShort")}</th>
                  <th className={th}>{t("ai.report.errors")}</th>
                  <th className={th}>{t("ai.report.cost")}</th>
                </tr>
              </thead>
              <tbody>
                {days.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-small text-muted">{t("ai.report.none")}</td></tr>
                ) : (
                  days.map(([day, d]) => (
                    <tr key={day} className="border-b border-hair last:border-0">
                      <td className={td} dir="ltr">{day}</td>
                      <td className={td}>{d.n}</td>
                      <td className={td}>{d.flagged}</td>
                      <td className={td}>{d.err}</td>
                      <td className={td} dir="ltr">{usd(d.usd)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div tabIndex={0} className={`${card} overflow-x-auto p-0`}>
            <h3 className="px-5 pt-4 text-small font-semibold">{t("ai.report.recent")}</h3>
            <table className="mt-2 w-full">
              <thead>
                <tr className="border-b border-hair">
                  <th className={th}>{t("ai.report.when")}</th>
                  <th className={th}>{t("ai.report.request")}</th>
                  <th className={th}>{t("ai.report.result")}</th>
                  <th className={th}>{t("ai.report.cost")}</th>
                </tr>
              </thead>
              <tbody>
                {recent.length === 0 ? (
                  <tr><td colSpan={4} className="px-3 py-6 text-center text-small text-muted">{t("ai.report.none")}</td></tr>
                ) : (
                  recent.map((r) => {
                    const q = r.requestId ? reqById.get(r.requestId) : null;
                    return (
                      <tr key={r.id} className="border-b border-hair last:border-0 align-top">
                        <td className={td}>{formatDateTime(r.createdAt, locale)}</td>
                        <td className={td} dir="ltr">{r.kind === "test" ? t("ai.report.test") : q ? `${q.senderName}${q.referenceNo ? ` · #${q.referenceNo}` : ""}` : "—"}</td>
                        <td className={td}>
                          {r.status === "ok" ? t("ai.res.ok") : r.status === "error" ? `${t("ai.res.error")} (${r.error ?? ""})` : r.flags.map((f) => t(`ai.flag.${f}` as never)).join("، ")}
                        </td>
                        <td className={td} dir="ltr">{usd(Number(r.costUsd))}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
        <p className="text-meta text-muted">{t("ai.report.note")}</p>
      </section>
        </>
      )}
    </div>
  );
}
