import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans_Arabic } from "next/font/google";
import { getLocale, getT } from "@/i18n/server";
import { dirOf } from "@/i18n/config";
import { I18nProvider } from "@/i18n/client";
import { ClientErrorReporter } from "@/components/client-error-reporter";
import "./globals.css";

// الخطوط تُستضاف مع التطبيق بدل ملف CSS خارجي من Google يؤخر ظهور الصفحة.
//
// preload: false مقصود. مع preload يضع Next وسم <link rel="preload"> لكل ملف خط،
// فتُنزَّل الأحد عشر ملفاً (222KB) على كل صفحة وفي كل لغة، وتتعطّل خاصية unicode-range
// في @font-face التي وُجدت لتمنع ذلك بالضبط: مستخدم الإنجليزية كان ينزّل 135KB من
// المحارف العربية لا يرسم بها حرفاً واحداً.
//
// بدونه يقرأ المتصفح unicode-range وينزّل الشريحة والوزن اللذين تحتاجهما الصفحة فقط،
// ومتى احتاجت نصاً عربياً نزّلها عندئذ — فلا يسقط شيء إلى خط احتياطي.
// الثمن: الخط يصل بعد تحليل CSS لا قبله، و display: "swap" يعرض النص فوراً بخط النظام
// ثم يبدّله. اخترنا هذا على حجب 222KB من المسار الحرج.
const sans = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  preload: false,
  variable: "--font-plex-sans",
});
const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  preload: false,
  variable: "--font-plex-mono",
});

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    title: { default: t("app.name"), template: t("app.titleTemplate") },
    description: "Template Definition Requests",
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={dirOf(locale)} className={`${sans.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">
        <ClientErrorReporter />
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
