import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { uuidSchema } from "@/lib/validation";
import { PageHeader, UserShell } from "@/components/user-shell";
import { VerifyProgress } from "../controls";

export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("ri.verifyTitle") };
}

export default async function VerifyPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, client } = await requireUser();
  const { t } = await getT();
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const imp = await db.requestImport.findFirst({ where: { id: id.data, clientId: client.id }, select: { id: true, status: true, fileName: true } });
  if (!imp) notFound();
  if (imp.status !== "PREVIEW") redirect(`/requests/import/${imp.id}`);
  return (
    <UserShell email={user.email} clientName={client.name} section="import">
      <PageHeader title={t("ri.verifyTitle")} intro={<span dir="ltr" className="font-mono text-sm">{imp.fileName}</span>} />
      <VerifyProgress importId={imp.id} />
    </UserShell>
  );
}
