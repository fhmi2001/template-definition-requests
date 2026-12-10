import type { NextRequest } from "next/server";
import { db } from "@/server/db";
import { getAdminSession } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { DASHBOARD_RANGES, loadDashboard, type DashboardRange } from "@/server/admin-dashboard";
import { buildDashboardWorkbook } from "@/server/dashboard-export";
import { uuidSchema } from "@/lib/validation";

/** تصدير لوحة المتابعة إلى Excel بنفس المدة والعميل المختارين. */
export async function GET(req: NextRequest) {
  if (!(await getAdminSession())) return new Response("Unauthorized", { status: 401 });
  const raw = Number(req.nextUrl.searchParams.get("range"));
  const range: DashboardRange = (DASHBOARD_RANGES as readonly number[]).includes(raw) ? (raw as DashboardRange) : 30;
  const id = uuidSchema.safeParse(req.nextUrl.searchParams.get("client"));
  const client = id.success ? await db.client.findUnique({ where: { id: id.data }, select: { id: true, name: true } }) : null;
  const { t, locale } = await getT();
  const data = await loadDashboard(range, client?.id ?? null);
  const buffer = await buildDashboardWorkbook(data, t, locale === "ar", client?.name ?? null);
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="dashboard-${range}d-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
