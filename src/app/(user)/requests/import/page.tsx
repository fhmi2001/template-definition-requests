import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { IMPORT_MAX_ROWS, IMPORT_MAX_VARIABLES } from "@/lib/request-import";
import { PageHeader, UserShell } from "@/components/user-shell";
import { LinkButton } from "@/components/link-button";
import { RequestsUploadForm } from "./upload-form";

/** الفحص بالذكاء الاصطناعي لعدة قوالب قد يطول. */
export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("ri.title") };
}

export default async function ImportRequestsPage() {
  const { user, client, behalf } = await requireUser();
  // وضع النيابة: رفع الإكسل من لوحة الإدارة
  if (behalf) redirect("/admin/upload");
  const { t } = await getT();
  const lines = ["ri.how1", "ri.how2", "ri.how3", "ri.how4", "ri.how5"] as const;
  return (
    <UserShell email={user.email} clientName={client.name} section="import">
      <PageHeader title={t("ri.title")} intro={t("ri.intro", { max: IMPORT_MAX_ROWS, vars: IMPORT_MAX_VARIABLES })}>
        <LinkButton href="/requests/import/template.xlsx" variant="outline" prefetch={false}>
          {t("ri.downloadTemplate")}
        </LinkButton>
      </PageHeader>
      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
        <h2 className="text-title font-bold">{t("ri.howTitle")}</h2>
        <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-body text-ink-2">
          {lines.map((k) => (
            <li key={k}>{t(k, { max: IMPORT_MAX_ROWS, vars: IMPORT_MAX_VARIABLES })}</li>
          ))}
        </ol>
      </section>
      <section className="rounded-2xl border border-line bg-surface p-6">
        <RequestsUploadForm />
      </section>
    </UserShell>
  );
}
