import { requireUser } from "@/server/auth/dal";
import { availableSendersForClient } from "@/server/client-senders";
import { getT } from "@/i18n/server";
import { buildRequestsTemplate } from "@/server/request-import/workbooks";

export async function GET() {
  const { client } = await requireUser();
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
