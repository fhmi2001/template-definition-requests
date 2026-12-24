import type { Metadata } from "next";
import { SettingsTabs } from "../settings-tabs";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { requireSuperAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { formatNumber } from "@/lib/format";
import { isFailureCause } from "@/lib/client-failure";
import { buttonClass, inputClass } from "@/components/button-styles";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("logs.title") };
}

/** سبب خطأ العميل المسجَّل مع الخطأ (لا يظهر له في صفحة الخطأ). */
function causeOf(metadata: unknown) {
  const cause = metadata && typeof metadata === "object" ? (metadata as { cause?: unknown }).cause : null;
  return isFailureCause(cause) ? cause : null;
}

const PAGE_SIZE = 50;
const RETENTION_DAYS = 90;
const LEVELS = ["error", "warn", "info"] as const;
const SOURCES = ["action", "server", "client"] as const;
const PERIODS = { "1h": 3_600_000, "24h": 86_400_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000 } as const;
type Period = keyof typeof PERIODS;

const LEVEL_STYLE: Record<string, string> = { error: "bg-danger-50 text-danger-700", warn: "bg-warn-50 text-warn-700", info: "bg-chip text-ink-2" };
const stamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

type Search = { level?: string; source?: string; period?: string; q?: string; page?: string };

/**
 * سجل التشغيل: كل إجراء ونتيجته وكل خطأ في الخادم أو المتصفح. للمشرف الرئيسي وحده.
 * البحث يطابق البريد، اسم الإجراء، نص الرسالة، ورقم الخطأ الذي يراه العميل في صفحة الخطأ.
 */
export default async function LogsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireSuperAdmin();
  const { t } = await getT();
  const sp = await searchParams;
  const level = (LEVELS as readonly string[]).includes(sp.level ?? "") ? sp.level! : "";
  const source = (SOURCES as readonly string[]).includes(sp.source ?? "") ? sp.source! : "";
  const period: Period = sp.period && sp.period in PERIODS ? (sp.period as Period) : "24h";
  const q = (sp.q ?? "").trim().slice(0, 120);
  const page = Math.max(1, Math.min(500, Number(sp.page) || 1));
  const since = new Date(Date.now() - PERIODS[period]);

  const where: Prisma.AppLogWhereInput = {
    createdAt: { gte: since },
    ...(level ? { level } : {}),
    ...(source ? { source } : {}),
    ...(q
      ? {
          OR: [
            { email: { contains: q, mode: "insensitive" } },
            { action: { contains: q, mode: "insensitive" } },
            { message: { contains: q, mode: "insensitive" } },
            { digest: { contains: q } },
            { path: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  // قبل تطبيق الترحيل لا يوجد الجدول: تُعرض رسالة بدل صفحة خطأ
  const loaded = await (async () => {
    try {
      // السجلات الأقدم من مدة الحفظ تُحذف عند فتح الصفحة
      await db.appLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - RETENTION_DAYS * 86_400_000) } } });
      const [rows, total, errors, rejected, all] = await Promise.all([
        db.appLog.findMany({ where, orderBy: { id: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
        db.appLog.count({ where }),
        db.appLog.count({ where: { createdAt: { gte: since }, level: "error" } }),
        db.appLog.count({ where: { createdAt: { gte: since }, outcome: "rejected" } }),
        db.appLog.count({ where: { createdAt: { gte: since } } }),
      ]);
      const clientIds = [...new Set(rows.map((r) => r.clientId).filter((x): x is string => !!x))];
      const clients = clientIds.length ? await db.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, name: true } }) : [];
      return { rows, total, errors, rejected, all, clientName: new Map<string, string>(clients.map((c): [string, string] => [c.id, c.name])) };
    } catch (err) {
      console.error("[logs] تعذّرت قراءة سجل التشغيل", err);
      return null;
    }
  })();

  const href = (patch: Partial<Record<keyof Search, string>>) => {
    const next = { level, source, period, q, page: "1", ...patch };
    const qs = Object.entries(next).filter(([k, v]) => v && !(k === "page" && v === "1") && !(k === "period" && v === "24h")).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
    return `/admin/settings/logs${qs ? `?${qs}` : ""}`;
  };
  const pages = loaded ? Math.max(1, Math.ceil(loaded.total / PAGE_SIZE)) : 1;
  const tile = (label: string, value: number, tone: string, to: string) => (
    <Link href={to} className="flex flex-col gap-2 rounded-2xl border border-line bg-surface px-5 py-4 hover:border-line-strong">
      <span className="text-meta font-semibold uppercase tracking-[0.08em] text-subtle">{label}</span>
      <span className={`text-[2rem] font-semibold leading-none tabular-nums ${tone}`}>{formatNumber(value)}</span>
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-[720px] flex-col gap-1.5">
        <h1 className="text-page font-bold">{t("settings.title")}</h1>
        <p className="text-small text-muted">{t("settings.intro")}</p>
      </div>

      <SettingsTabs active="logs" />

      <div className="flex max-w-[720px] flex-col gap-1">
        <h2 className="text-title font-semibold">{t("logs.title")}</h2>
        <p className="text-small text-muted">{t("logs.intro", { n: RETENTION_DAYS })}</p>
      </div>

      {!loaded ? (
        <p className="rounded-2xl border border-warn-600 bg-warn-50 p-5 text-small text-warn-700">{t("logs.notReady")}</p>
      ) : (
        <>
          <section className="grid grid-cols-3 gap-3">
            {tile(t("logs.tile.errors"), loaded.errors, loaded.errors ? "text-danger-700" : "text-ink", href({ level: "error", source: "" }))}
            {tile(t("logs.tile.rejected"), loaded.rejected, "text-warn-700", href({ level: "warn", source: "" }))}
            {tile(t("logs.tile.all"), loaded.all, "text-ink", href({ level: "", source: "" }))}
          </section>

          <form method="get" action="/admin/settings/logs" className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-surface p-4">
            <label className="flex min-w-56 flex-1 flex-col gap-1.5 text-meta font-semibold">
              {t("logs.search")}
              <input name="q" defaultValue={q} dir="auto" placeholder={t("logs.searchHint")} className={inputClass(false)} />
            </label>
            <label className="flex flex-col gap-1.5 text-meta font-semibold">
              {t("logs.period")}
              <select name="period" defaultValue={period} className={inputClass(false)}>
                {(Object.keys(PERIODS) as Period[]).map((p) => (
                  <option key={p} value={p}>
                    {t(`logs.period.${p}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-meta font-semibold">
              {t("logs.level")}
              <select name="level" defaultValue={level} className={inputClass(false)}>
                <option value="">{t("logs.any")}</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {t(`logs.level.${l}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-meta font-semibold">
              {t("logs.source")}
              <select name="source" defaultValue={source} className={inputClass(false)}>
                <option value="">{t("logs.any")}</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {t(`logs.source.${s}`)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass("primary")}>{t("logs.apply")}</button>
          </form>

          <p className="text-meta text-muted">{t("logs.count", { n: formatNumber(loaded.total) })}</p>

          <section className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface">
            {loaded.rows.length === 0 ? <p className="px-5 py-10 text-center text-small text-muted">{t("logs.empty")}</p> : null}
            {loaded.rows.map((r) => (
              <details key={String(r.id)} className="group border-b border-hair last:border-b-0">
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-small hover:bg-canvas-2">
                  <span dir="ltr" className="flex-none font-mono text-meta text-subtle">{stamp.format(r.createdAt)}</span>
                  <span className={`flex-none rounded-full px-2.5 py-0.5 text-meta font-semibold ${LEVEL_STYLE[r.level] ?? LEVEL_STYLE.info}`}>{t.x(`logs.level.${r.level}`)}</span>
                  <span dir="ltr" className="flex-none font-mono font-semibold">{r.action}</span>
                  <span className="flex-none text-meta text-muted">{t.x(`logs.outcome.${r.outcome}`)}</span>
                  <span dir="ltr" className="min-w-0 truncate text-meta text-ink-2">{r.email ?? t.x(`logs.actor.${r.actor}`)}</span>
                  {r.message ? <span dir="auto" className="min-w-0 flex-1 truncate text-meta text-muted">{r.message}</span> : <span className="flex-1" />}
                  {r.durationMs !== null ? <span dir="ltr" className="flex-none text-meta tabular-nums text-subtle">{formatNumber(r.durationMs)} ms</span> : null}
                </summary>
                <dl className="grid gap-x-8 gap-y-2 border-t border-hair bg-canvas-2 px-4 py-4 text-meta sm:grid-cols-2">
                  {(
                    [
                      [t("logs.f.actor"), `${t.x(`logs.actor.${r.actor}`)}${r.email ? ` · ${r.email}` : ""}`],
                      [t("col.client"), r.clientId ? (loaded.clientName.get(r.clientId) ?? r.clientId) : "—"],
                      [t("logs.source"), t.x(`logs.source.${r.source}`)],
                      [t("logs.f.path"), r.path ?? "—"],
                      [t("logs.f.digest"), r.digest ?? "—"],
                      [t("logs.f.ip"), r.ipAddress ?? "—"],
                      [t("logs.f.agent"), r.userAgent ?? "—"],
                      [t("logs.f.meta"), r.metadata ? JSON.stringify(r.metadata) : "—"],
                    ] as [string, string][]
                  ).map(([k, v]) => (
                    <div key={k} className="flex min-w-0 gap-3">
                      <dt className="w-28 flex-none text-subtle">{k}</dt>
                      <dd dir="auto" className="min-w-0 break-words font-mono text-ink-2">{v}</dd>
                    </div>
                  ))}
                  {causeOf(r.metadata)
                    ? ([["logs.f.cause", `logs.cause.${causeOf(r.metadata)}`], ["logs.f.fix", `logs.fix.${causeOf(r.metadata)}`]] as const).map(([k, v]) => (
                        <div key={k} className="flex min-w-0 gap-3 sm:col-span-2">
                          <dt className="w-28 flex-none text-subtle">{t(k)}</dt>
                          <dd className="min-w-0 break-words font-semibold text-ink">{t.x(v)}</dd>
                        </div>
                      ))
                    : null}
                  {r.message ? (
                    <div className="flex min-w-0 gap-3 sm:col-span-2">
                      <dt className="w-28 flex-none text-subtle">{t("logs.f.message")}</dt>
                      <dd dir="auto" className="min-w-0 whitespace-pre-wrap break-words text-ink">{r.message}</dd>
                    </div>
                  ) : null}
                  {r.stack ? (
                    <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                      <dt className="text-subtle">{t("logs.f.stack")}</dt>
                      <dd>
                        <pre dir="ltr" className="max-h-72 overflow-auto rounded-xl border border-line bg-surface p-3 text-start font-mono text-[12px] leading-5">{r.stack}</pre>
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </details>
            ))}
          </section>

          {pages > 1 ? (
            <nav className="flex items-center justify-between gap-3 text-small" aria-label={t("logs.pages")}>
              {page > 1 ? <Link href={href({ page: String(page - 1) })} className={buttonClass("outline", "sm")}>{t("logs.prev")}</Link> : <span />}
              <span className="tabular-nums text-muted">{t("logs.pageOf", { n: page, total: pages })}</span>
              {page < pages ? <Link href={href({ page: String(page + 1) })} className={buttonClass("outline", "sm")}>{t("logs.next")}</Link> : <span />}
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
