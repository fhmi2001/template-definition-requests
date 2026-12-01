import { db } from "@/server/db";
import { verifyPledgeLink } from "@/server/agent-api/pledge-link";
import { uuidSchema } from "@/lib/validation";
import { hitRateLimit } from "@/server/auth/rate-limit";
import { requestMeta } from "@/server/http-meta";

export const dynamic = "force-dynamic";

/** الصفحة التي يعمل فيها الوكيل (بوابة STC) يجوز لها قراءة الملف بـ fetch لرفعه كمرفق. */
const ALLOWED_ORIGIN = "https://sms.stc.com.sa";
const CORS = { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, Vary: "Origin", "Cache-Control": "no-store" } as const;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS, "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "600" } });
}

/**
 * GET /api/agent/pledge?t=<رابط موقّع من /api/agent/requests>
 * يُرجع ملف خطاب التعهد. لا يحتاج رمزاً في الترويسة (الوصول بتوقيع مؤقت ولملف واحد)، والمحاولات محدودة لكل IP.
 */
export async function GET(request: Request) {
  const { ip } = await requestMeta();
  const rl = await hitRateLimit(`agent-pledge:${ip}`, 30, 60);
  if (!rl.allowed) return new Response("Too many requests", { status: 429, headers: CORS });

  const token = new URL(request.url).searchParams.get("t") ?? "";
  const id = uuidSchema.safeParse(verifyPledgeLink(token) ?? "");
  if (!id.success) return new Response("Not found", { status: 404, headers: CORS });

  const file = await db.requestAttachment.findUnique({ where: { id: id.data }, select: { fileName: true, mimeType: true, data: true, kind: true } });
  if (!file || file.mimeType !== "application/pdf") return new Response("Not found", { status: 404, headers: CORS });

  return new Response(new Uint8Array(file.data), {
    headers: {
      ...CORS,
      "Content-Type": "application/pdf",
      "Content-Disposition": "attachment; filename=\"pledge.pdf\"",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
