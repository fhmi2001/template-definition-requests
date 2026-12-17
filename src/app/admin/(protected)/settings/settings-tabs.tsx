import Link from "next/link";
import { getT } from "@/i18n/server";

export type SettingsTab = "claude" | "sms" | "logs" | "emails";

const TABS: { key: SettingsTab; href: string; label: "settings.tab.claude" | "settings.tab.sms" | "logs.title" | "em.title" }[] = [
  { key: "claude", href: "/admin/settings?tab=claude", label: "settings.tab.claude" },
  { key: "sms", href: "/admin/settings?tab=sms", label: "settings.tab.sms" },
  { key: "logs", href: "/admin/settings/logs", label: "logs.title" },
  { key: "emails", href: "/admin/settings/emails", label: "em.title" },
];

/** Tabs shared by every settings page, so the other tabs stay reachable from «سجل التشغيل» and «تقرير الإيميلات». */
export async function SettingsTabs({ active }: { active: SettingsTab }) {
  const { t } = await getT();
  return (
    <nav aria-label={t("settings.title")} className="flex flex-wrap gap-1 border-b border-line">
      {TABS.map(({ key, href, label }) => (
        <Link
          key={key}
          href={href}
          aria-current={active === key ? "page" : undefined}
          className={`-mb-px min-h-11 border-b-2 px-4 py-2.5 text-small ${active === key ? "border-brand-600 font-semibold text-brand-700" : "border-transparent text-muted hover:text-ink"}`}
        >
          {t(label)}
        </Link>
      ))}
    </nav>
  );
}
