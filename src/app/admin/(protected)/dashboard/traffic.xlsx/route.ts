import type { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { getAdminSession } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { TRAFFIC_STATUSES, loadTrafficReport, type TrafficStatus } from "@/server/traffic/report";
import { formatMonth } from "@/lib/format";

/** تصدير تقرير الترافيك بنفس الشهر والحالة المختارين. النسب فقط، كما في الصفحة. */
export async function GET(req: NextRequest) {
  if (!(await getAdminSession())) return new Response("Unauthorized", { status: 401 });
  const rawMonth = req.nextUrl.searchParams.get("month") ?? "";
  const rawStatus = req.nextUrl.searchParams.get("status") ?? "";
  const status = (TRAFFIC_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as TrafficStatus) : null;
  const report = await loadTrafficReport(/^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : null);
  if (!report) return new Response("No traffic data", { status: 404 });
  const { t, locale } = await getT();

  const wb = new ExcelJS.Workbook();
  wb.creator = "Template Definition Requests";
  const ws = wb.addWorksheet(formatMonth(report.month, "en").slice(0, 31), { views: [{ state: "frozen", ySplit: 1, rightToLeft: locale === "ar" }] });
  const header = ["#", t("tr.th.client"), t("dash.tr.col.share"), t("dash.tr.col.status"), t("dash.tr.col.total"), t("rv.RECEIVED"), t("rv.UNDER_REVIEW"), t("rv.APPROVED"), t("rv.REJECTED")];
  ws.columns = header.map((h, i) => ({ header: h, key: String(i), width: [6, 40, 14, 18, 12, 12, 14, 12, 12][i] }));
  const head = ws.getRow(1);
  head.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF22804E" } };
  head.height = 22;

  report.rows.forEach((r, i) => {
    if (status && r.status !== status) return;
    // النسبة تُكتب كسر عشري بتنسيق % ليبقى العمود قابلاً للفرز والجمع في Excel
    const row = ws.addRow([i + 1, r.name, r.share / 100, t(`dash.tr.st.${r.status}`), r.total, r.received, r.sent, r.approved, r.rejected]);
    row.font = { name: "Arial" };
    row.getCell(3).numFmt = "0.00%";
  });

  const buffer = await wb.xlsx.writeBuffer();
  const suffix = status ? `-${status}` : "";
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="traffic-${report.month.toISOString().slice(0, 7)}${suffix}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
