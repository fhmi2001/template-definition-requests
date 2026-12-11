import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { uuidSchema } from "@/lib/validation";
import { ImportPreviewBody, importHasOutcome } from "@/app/(user)/requests/import/[id]/preview-body";

export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("au.title") };
}

/** معاينة دفعة رفعتها الإدارة نيابةً عن العميل ثم تقديمها: نفس صفحة العميل بإجراءات الإدارة. */
export default async function AdminUploadPreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  await requireAdmin();
  const { t } = await getT();
  const tabParam = (await searchParams).tab;
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const imp = await db.requestImport.findFirst({
    where: { id: id.data, adminId: { not: null } },
    select: {
      id: true, fileName: true, status: true, rows: true, result: true, pledgeName: true, pledgeSha256: true, createdAt: true,
      notifyEmail: true, sendEmail: true, locale: true, client: { select: { name: true } },
    },
  });
  if (!imp) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="text-[13px] text-muted">
          <Link href="/admin/upload" className="text-brand-600 underline-offset-4 hover:underline">
            {t("au.title")}
          </Link>{" "}
          <span aria-hidden="true">/</span> <span dir="auto">{imp.fileName}</span>
        </div>
        <h1 className="text-[28px] font-bold">{t(importHasOutcome(imp) ? "ri.resultTitle" : "ri.previewTitle")}</h1>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 rounded-2xl border border-line bg-surface p-4 text-sm">
          <div>
            <dt className="text-[13px] text-muted">{t("col.client")}</dt>
            <dd className="font-semibold">{imp.client.name}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">{t("au.notifyEmail")}</dt>
            <dd dir="ltr" className="font-mono">{imp.notifyEmail ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">{t("au.sendEmail")}</dt>
            <dd>{imp.sendEmail ? t("common.yes") : t("common.no")}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">{t("au.locale")}</dt>
            <dd>{imp.locale === "en" ? "English" : "العربية"}</dd>
          </div>
        </dl>
      </div>
      <ImportPreviewBody imp={imp} tabParam={tabParam} base="/admin/upload" admin />
    </div>
  );
}
