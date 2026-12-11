import type { Metadata } from "next";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { PageHeader, UserShell } from "@/components/user-shell";
import { LinkButton } from "@/components/link-button";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("start.title") };
}

/** أول صفحة بعد الدخول: تسجيل الطلب يدوياً، أو رفع عدة طلبات عبر ملف Excel. */
export default async function StartPage() {
  const { user, client } = await requireUser();
  const { t } = await getT();
  const cards = [
    { href: "/home", title: t("start.manual"), body: t("start.manualBody"), cta: t("start.manualCta"), primary: true },
    { href: "/requests/import", title: t("start.excel"), body: t("start.excelBody"), cta: t("start.excelCta"), primary: false },
  ];
  return (
    <UserShell email={user.email} clientName={client.name}>
      <PageHeader title={t("start.title")} intro={t("start.intro")} />
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {cards.map((c) => (
          <div key={c.href} className="flex flex-col justify-between gap-5 rounded-2xl border border-line bg-surface p-6">
            <div className="flex flex-col gap-2">
              <h2 className="text-title font-bold">{c.title}</h2>
              <p className="text-body text-muted">{c.body}</p>
            </div>
            <div>
              <LinkButton href={c.href} variant={c.primary ? "primary" : "outline"}>
                {c.cta}
              </LinkButton>
            </div>
          </div>
        ))}
      </section>
    </UserShell>
  );
}
