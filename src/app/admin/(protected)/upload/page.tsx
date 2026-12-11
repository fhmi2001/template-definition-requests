import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { importIsExpired } from "@/server/request-import/apply";
import { formatDateTime } from "@/lib/format";
import type { ApplyOutcome, RowResult } from "@/lib/request-import";
import { AdminUploadForms } from "./upload-forms";

/** الفحص بالذكاء الاصطناعي لعدة قوالب قد يطول. */
export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("au.title") };
}

/** رفع الطلبات من الإدارة نيابةً عن العميل: إكسل أو إدخال يدوي. متاح لكل حسابات الإدارة. */
export default async function AdminUploadPage() {
  await requireAdmin();
  const { t, locale } = await getT();
  const [clients, recent] = await Promise.all([
    db.client.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.requestImport.findMany({
      where: { adminId: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: { id: true, fileName: true, status: true, createdAt: true, rows: true, result: true, notifyEmail: true, sendEmail: true, client: { select: { name: true } }, admin: { select: { username: true } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[28px] font-bold">{t("au.title")}</h1>
        <p className="text-sm leading-6 text-muted">{t("au.intro")}</p>
      </div>

      <AdminUploadForms clients={clients} />

      <section aria-labelledby="au-recent" className="flex flex-col gap-3">
        <h2 id="au-recent" className="text-lg font-bold">
          {t("au.recent")}
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead className="bg-canvas-2 text-[13px] text-muted">
              <tr>
                {(["au.col.when", "col.client", "au.col.source", "au.col.email", "au.col.count", "au.col.by", "au.col.status"] as const).map((k) => (
                  <th key={k} className="border-b border-line px-3 py-3 text-start font-semibold">
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted">
                    {t("au.noRecent")}
                  </td>
                </tr>
              ) : null}
              {recent.map((r) => {
                const rows = r.rows as unknown as RowResult[];
                const created = ((r.result as unknown as ApplyOutcome[] | null) ?? []).filter((o) => o.status === "created").length;
                const expired = r.status === "PREVIEW" && importIsExpired(r.createdAt);
                const status = r.status === "APPLIED" ? t("au.st.applied", { n: created }) : r.status === "CANCELLED" ? t("au.st.cancelled") : expired ? t("au.st.expired") : t("au.st.preview");
                return (
                  <tr key={r.id} className="border-b border-line last:border-b-0">
                    <td className="whitespace-nowrap px-3 py-3">
                      <Link href={`/admin/upload/${r.id}`} className="text-brand-600 underline-offset-4 hover:underline">
                        {formatDateTime(r.createdAt, locale)}
                      </Link>
                    </td>
                    <td className="px-3 py-3">{r.client.name}</td>
                    <td dir="auto" className="px-3 py-3">{r.fileName}</td>
                    <td dir="ltr" className="px-3 py-3 text-start font-mono text-[13px]">
                      {r.notifyEmail ?? "—"}
                      {r.sendEmail ? "" : ` (${t("au.noEmail")})`}
                    </td>
                    <td className="px-3 py-3 tabular-nums">{rows.length}</td>
                    <td dir="ltr" className="px-3 py-3 text-start">{r.admin?.username ?? "—"}</td>
                    <td className="px-3 py-3">{status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
