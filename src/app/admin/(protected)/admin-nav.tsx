"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/translate";

const icon = (d: string): ReactNode => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
    <path d={d} />
  </svg>
);

const items: { href: string; label: MessageKey; icon: ReactNode; superOnly?: boolean }[] = [
  { href: "/admin/dashboard", label: "nav.dashboard", icon: icon("M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z") },
  { href: "/admin/requests", label: "nav.requests", icon: icon("M4 5h16v11H8l-4 4V5z") },
  { href: "/admin/upload", label: "nav.upload", icon: icon("M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M12 18v-6M9 15l3-3 3 3") },
  // تحديث الحالات من تقرير STC: المقبول والمرفوض
  { href: "/admin/stc-status", label: "nav.stcStatus", icon: icon("M4 12a8 8 0 0 1 14-5.3M20 4v5h-5M20 12a8 8 0 0 1-14 5.3M4 20v-5h5") },
  { href: "/admin/clients", label: "nav.clients", icon: icon("M4 21V7l8-4 8 4v14M9 21v-6h6v6M8 10h.01M12 10h.01M16 10h.01") },
  { href: "/admin/senders", label: "nav.senders", icon: icon("M12 12a4 4 0 1 0-4-4M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1") },
  { href: "/admin/imports", label: "nav.imports", icon: icon("M12 16V4M7 9l5-5 5 5M4 20h16") },
  // فريق الإدارة: للمشرف الرئيسي وحده (الصفحة نفسها تتحقق من ذلك في الخادم)
  { href: "/admin/users", label: "nav.users", icon: icon("M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M21 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"), superOnly: true },
  { href: "/admin/settings", label: "nav.settings", icon: icon("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"), superOnly: true },
];

/** قائمة الإدارة: عمودية في الشاشات الواسعة، وشريط أفقي قابل للتمرير على الجوال. */
export function AdminNav({ superAdmin = false }: { superAdmin?: boolean }) {
  const pathname = usePathname();
  const t = useT();
  return (
    <nav aria-label={t("nav.label")} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
      {items
        .filter((item) => superAdmin || !item.superOnly)
        .map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 flex-none items-center gap-3 rounded-xl px-3.5 text-small transition-colors lg:flex-auto ${
                active ? "rounded-ss-sm bg-brand-600 font-semibold text-white" : "text-night-fg hover:bg-night-2"
              }`}
            >
              {item.icon}
              {t(item.label)}
            </Link>
          );
        })}
    </nav>
  );
}
