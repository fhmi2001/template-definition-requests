import ExcelJS from "exceljs";
import { getAdminSession, isSuperAdmin } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { referenceText } from "@/server/requests";
import { exportStamp } from "@/server/clients-export";
import { clientNames, emailWhere, parseEmailFilters, riyadhStamp } from "@/server/email-report";
import { db } from "@/server/db";

const MAX_ROWS = 50_000;

/** تقرير الإيميلات إلى Excel بنفس فلاتر الصفحة. للمشرف الرئيسي وحده. */
export async function GET(req: Request) {
  const s = await getAdminSession();
  if (!s || !isSuperAdmin(s.admin)) return new Response("Not found", { status: 404 });
  const { t, locale } = await getT();
  const url = new URL(req.url);
  const f = parseEmailFilters((k) => url.searchParams.get(k));
  const rows = await db.emailLog.findMany({ where: emailWhere(f), orderBy: { id: "desc" }, take: MAX_ROWS });
  const names = await clientNames(rows.map((r) => r.clientId));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Template Definition Requests";
  const sheet = wb.addWorksheet("Emails", { views: [{ state: "frozen", ySplit: 1, rightToLeft: locale === "ar" }] });
  const header = [t("em.col.date"), t("em.col.kind"), t("col.client"), t("em.col.to"), t("em.col.templates"), t("rv.APPROVED"), t("rv.REJECTED"), t("em.col.refs"), t("em.col.result"), t("em.col.subject"), t("em.col.error")];
  sheet.columns = header.map((h, i) => ({ header: h, key: String(i), width: [18, 22, 26, 32, 10, 10, 10, 40, 12, 50, 40][i] }));
  const head = sheet.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22804E" } };
  head.height = 22;
  for (const r of rows) {
    sheet.addRow([
      riyadhStamp.format(r.createdAt),
      t.x(`em.kind.${r.kind}`),
      r.clientId ? (names.get(r.clientId) ?? "") : "",
      r.toEmail,
      r.templateCount,
      r.approvedCount,
      r.rejectedCount,
      r.refs.map((n) => referenceText(n)).join(", "),
      t.x(`em.result.${r.status}`),
      r.subject,
      r.error ?? "",
    ]);
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="emails-${exportStamp()}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
