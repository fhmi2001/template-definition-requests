import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/dal";
import { availableSendersForClient } from "@/server/client-senders";
import { getT } from "@/i18n/server";
import { uuidSchema } from "@/lib/validation";
import { buildRequestsTemplate } from "@/server/request-import/workbooks";

/** قالب الإكسل نفسه الذي ينزّله العميل، بأسماء مرسلي العميل المختار. */
export async function GET(req: NextRequest) {
  await requireAdmin();
  const id = uuidSchema.safeParse(req.nextUrl.searchParams.get("clientId"));
  if (!id.success) notFound();
  const client = await db.client.findUnique({ where: { id: id.data }, select: { id: true } });
  if (!client) notFound();
  const { t, locale } = await getT();
  const senders = await availableSendersForClient(client.id);
  const buffer = await buildRequestsTemplate(t, locale, senders.map((s) => s.name));
  return new Response(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="template-requests.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
