import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/dal";
import { getT } from "@/i18n/server";
import { uuidSchema } from "@/lib/validation";
import type { ApplyOutcome, RowResult } from "@/lib/request-import";
import { buildResultsWorkbook } from "@/server/request-import/workbooks";

/** نتائج الفحص: scope=failed للقوالب غير المجتازة فقط، scope=all للمجتازة وغير المجتازة. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { client } = await requireUser();
  const id = uuidSchema.safeParse((await ctx.params).id);
  if (!id.success) notFound();
  const imp = await db.requestImport.findFirst({
    where: { id: id.data, clientId: client.id, adminId: null },
    select: { rows: true, result: true, pledgeSha256: true, status: true },
  });
  if (!imp) notFound();
  const { t } = await getT();
  const scope = req.nextUrl.searchParams.get("scope") === "failed" ? "failed" : "all";
  const buffer = await buildResultsWorkbook({
    t,
    rows: imp.rows as unknown as RowResult[],
    outcomes: imp.result as unknown as ApplyOutcome[] | null,
    pledgeUploaded: !!imp.pledgeSha256,
    scope,
  });
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="requests-${scope}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
