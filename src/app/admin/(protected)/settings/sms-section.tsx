import { getT } from "@/i18n/server";
import { CARD_SHELL } from "@/components/surfaces";
import { db } from "@/server/db";
import { formatDateTime, formatNumber } from "@/lib/format";
import { getSmsSettings, publicSmsSettings } from "@/server/sms/settings";
import { SmsSettingsForm } from "./sms-form";

const card = `${CARD_SHELL} p-5`;
const th = "px-3 py-2 text-start text-meta font-semibold text-muted";
const td = "px-3 py-2.5 text-small tabular-nums";
const riyadhDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(d);

/** إعدادات التحقق عبر SMS وتقرير الرسائل (آخر 30 يوماً). */
export async function SmsSection() {
  const { t, locale } = await getT();
  const pub = publicSmsSettings(await getSmsSettings());
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [rows, recent] = await Promise.all([
    db.smsLog.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true, status: true, purpose: true }, orderBy: { createdAt: "desc" }, take: 20000 }),
    db.smsLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const sent = rows.filter((r) => r.status === "sent").length;
  const failed = rows.length - sent;
  const byDay = new Map<string, { n: number; failed: number }>();
  for (const r of rows) {
    const k = riyadhDay(r.createdAt);
    const d = byDay.get(k) ?? { n: 0, failed: 0 };
    d.n++;
    if (r.status !== "sent") d.failed++;
    byDay.set(k, d);
  }
  const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 14);
  const stat = (label: string, value: string) => (
    <div className={card}>
      <p className="text-meta text-muted">{label}</p>
      <p className="mt-1 text-title font-semibold tabular-nums">{value}</p>
    </div>
  );
  const on = pub.enabled && !!pub.tokenMasked;

  return (
    <>
      <section aria-labelledby="sms-title" className={`${card} flex flex-col gap-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sms-title" className="text-title font-semibold">{t("sms.title")}</h2>
          <span className={`rounded-full px-3 py-1 text-meta font-semibold ${on ? "bg-brand-50 text-brand-700" : "bg-chip text-muted"}`}>
            {on ? t("ai.state.on") : t("ai.state.off")}
          </span>
        </div>
        <p className="max-w-[760px] text-small text-muted">{t("sms.intro")}</p>
        <SmsSettingsForm s={pub} />
      </section>

      <section aria-labelledby="sms-rep-title" className="flex flex-col gap-4">
        <h2 id="sms-rep-title" className="text-title font-semibold">{t("sms.report.title")}</h2>
        <div className="grid grid-cols-3 gap-3">
          {stat(t("sms.report.total"), formatNumber(rows.length))}
          {stat(t("sms.report.sent"), formatNumber(sent))}
          {stat(t("sms.report.failed"), formatNumber(failed))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {/* tabIndex=0: الجدول أوسع من حاويته على الشاشات الضيّقة ولا يحتوي عنصراً قابلاً للتركيز، فبدونه لا يستطيع مستخدم لوحة المفاتيح تمريره لرؤية الأعمدة الأخيرة. */}
          <div tabIndex={0} className={`${card} overflow-x-auto p-0`}>
            <h3 className="px-5 pt-4 text-small font-semibold">{t("ai.report.daily")}</h3>
            <table className="mt-2 w-full">
              <thead>
                <tr className="border-b border-hair">
                  <th className={th}>{t("ai.report.day")}</th>
                  <th className={th}>{t("sms.report.total")}</th>
                  <th className={th}>{t("sms.report.failed")}</th>
                </tr>
              </thead>
              <tbody>
                {days.length === 0 ? (
                  <tr><td colSpan={3} className="px-3 py-6 text-center text-small text-muted">{t("ai.report.none")}</td></tr>
                ) : (
                  days.map(([day, d]) => (
                    <tr key={day} className="border-b border-hair last:border-0">
                      <td className={td} dir="ltr">{day}</td>
                      <td className={td}>{d.n}</td>
                      <td className={td}>{d.failed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div tabIndex={0} className={`${card} overflow-x-auto p-0`}>
            <h3 className="px-5 pt-4 text-small font-semibold">{t("ai.report.recent")}</h3>
            <table className="mt-2 w-full min-w-[520px]">
              <thead>
                <tr className="border-b border-hair">
                  <th className={th}>{t("ai.report.when")}</th>
                  <th className={th}>{t("col.email")}</th>
                  <th className={th}>{t("col.mobile")}</th>
                  <th className={th}>{t("ai.report.result")}</th>
                </tr>
              </thead>
              <tbody>
                {recent.length === 0 ? (
                  <tr><td colSpan={4} className="px-3 py-6 text-center text-small text-muted">{t("ai.report.none")}</td></tr>
                ) : (
                  recent.map((r) => (
                    <tr key={r.id} className="border-b border-hair last:border-0 align-top">
                      <td className={td}>{formatDateTime(r.createdAt, locale)}</td>
                      <td className={td} dir="ltr">{r.purpose === "test" ? t("ai.report.test") : (r.email ?? "—")}</td>
                      <td className={td} dir="ltr">{r.mobileMasked}</td>
                      <td className={td}>{r.status === "sent" ? t("sms.report.ok") : `${t("sms.report.fail")}${r.error ? ` (${r.error})` : ""}`}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        <p className="text-meta text-muted">{t("sms.report.note")}</p>
      </section>
    </>
  );
}
