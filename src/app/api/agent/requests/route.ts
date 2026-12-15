import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { requestMeta } from "@/server/http-meta";
import { authenticateAgent, json } from "@/server/agent-api/auth";
import { mobilyClassification, mobilyVariables } from "@/server/agent-api/mobily";
import { composeMessage, messageSignature } from "@/lib/template-rules";
import { referenceText } from "@/server/requests";
import { signPledgeLink } from "@/server/agent-api/pledge-link";

export const dynamic = "force-dynamic";

const STATUSES = ["RECEIVED", "UNDER_REVIEW"] as const;

/**
 * GET /api/agent/requests?status=RECEIVED&limit=25&offset=0&excludeSender=Janalkhair,Other
 * قراءة فقط: الطلبات المقدَّمة بحالة «مستلم» (أو «لدى الهيئة» لمعرفة ما ينتظر نتيجة)، من الأقدم، مع كل ما يلزم لتقديمها في Mobily.
 */
export async function GET(request: Request) {
  const denied = await authenticateAgent(request);
  if (denied) return denied;

  const q = new URL(request.url).searchParams;
  const status = q.get("status") ?? "RECEIVED";
  if (!(STATUSES as readonly string[]).includes(status)) return json({ error: "invalid_status", allowed: STATUSES }, 400);
  const limitRaw = Number(q.get("limit") ?? 25);
  const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(limitRaw, 50) : 25;
  // offset: للتنقل بعد طلبات تُتخطى وتبقى «مستلم»، فلا تحجب ما بعدها
  const offsetRaw = Number(q.get("offset") ?? 0);
  const offset = Number.isInteger(offsetRaw) && offsetRaw >= 0 ? Math.min(offsetRaw, 100_000) : 0;
  const exclude = (q.get("excludeSender") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);

  const rows = await db.templateRequest.findMany({
    where: {
      status: "SUBMITTED",
      reviewStatus: status as (typeof STATUSES)[number],
      ...(exclude.length ? { NOT: exclude.map((name) => ({ senderName: { equals: name, mode: "insensitive" as const } })) } : {}),
    },
    orderBy: [{ submittedAt: "asc" }, { referenceNo: "asc" }],
    skip: offset,
    take: limit,
    include: {
      client: { select: { name: true } },
      sender: { select: { clientName: true, customerType: true, enterpriseUnifiedNumber: true, crNumber: true } },
      attachments: { where: { mimeType: "application/pdf" }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, fileName: true, size: true } },
    },
  });

  await audit({ adminId: null, action: "agent.requests_read", entityType: "template_request", metadata: { status, count: rows.length, via: "agent-api" }, ip: (await requestMeta()).ip });

  const origin = new URL(request.url).origin;
  return json({
    count: rows.length,
    requests: rows.map((r) => ({
      referenceNo: r.referenceNo,
      reference: referenceText(r.referenceNo),
      reviewStatus: r.reviewStatus,
      authorityRef: r.authorityRef,
      submittedAt: r.submittedAt,
      locale: r.locale,
      sender: {
        name: r.senderName,
        type: r.senderType,
        mobilyClassification: mobilyClassification(r.senderType),
        awarenessClientName: r.awarenessClientName,
      },
      customer: {
        name: r.sender?.clientName ?? r.client.name,
        type: r.customerType ?? r.sender?.customerType ?? null,
        enterpriseUnifiedNumber: r.sender?.enterpriseUnifiedNumber ?? null,
        crNumber: r.sender?.crNumber ?? null,
      },
      /** استثناءات طلبها العميل بخطاب تعهد (مثل تجاوز عدد المتغيرات). غير فارغة = الطلب يحتاج خطاب التعهد. */
      exceptions: r.exceptions,
      /** خطاب التعهد (PDF) إن وُجد: url رابط مؤقت (10 دقائق) يُقرأ بـ fetch من صفحة STC ثم يُرفع في Supporting Document. */
      pledge: r.attachments[0]
        ? { fileName: r.attachments[0].fileName, size: r.attachments[0].size, url: `${origin}/api/agent/pledge?t=${signPledgeLink(r.attachments[0].id)}` }
        : null,
      template: {
        name: r.templateName,
        description: r.templateDescription,
        content: r.content,
        /** النص كما يُلصق في Mobily (مع سطر Client Name للتوعوي). */
        message: composeMessage(r.content ?? "", messageSignature(r.senderType, r.awarenessClientName)),
        variables: mobilyVariables(r.variables, r.content),
      },
    })),
  });
}
