import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { uuidSchema } from "@/lib/validation";
import { PageHeader, UserShell } from "@/components/user-shell";
import { LinkButton } from "@/components/link-button";
import { ImportPreviewBody, importHasOutcome } from "./preview-body";

export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("ri.previewTitle") };
}

export default async function ImportPreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { user, client } = await requireUser();
  const { t } = await getT();
  const tabParam = (await searchParams).tab;
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const imp = await db.requestImport.findFirst({
    // دفعات الإدارة (الرفع نيابةً عن العميل) لا تظهر للعميل
    where: { id: id.data, clientId: client.id, adminId: null },
    select: { id: true, fileName: true, status: true, rows: true, result: true, pledgeName: true, pledgeSha256: true, createdAt: true },
  });
  if (!imp) notFound();

  const outcomes = importHasOutcome(imp);

  return (
    <UserShell email={user.email} clientName={client.name} section="import">
      <PageHeader title={t(outcomes ? "ri.resultTitle" : "ri.previewTitle")} intro={<span dir="ltr" className="font-mono text-sm">{imp.fileName}</span>}>
        <LinkButton href="/requests/import" variant="outline">
          {t("ri.newUpload")}
        </LinkButton>
      </PageHeader>
      <ImportPreviewBody imp={imp} tabParam={tabParam} base="/requests/import" />
    </UserShell>
  );
}
