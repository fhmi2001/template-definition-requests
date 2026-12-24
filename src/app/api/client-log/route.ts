import type { NextRequest } from "next/server";
import { currentActor, writeLog } from "@/server/app-log";
import { hitRateLimit } from "@/server/auth/rate-limit";
import { isFailureCause } from "@/lib/client-failure";

/**
 * يستقبل أخطاء متصفح العميل (صفحة الخطأ، وأخطاء JavaScript غير المعالَجة) ويكتبها في سجل التشغيل.
 * مفتوح بلا دخول (الخطأ قد يقع في صفحة الدخول)، لذلك: حد محاولات لكل عنوان، وحقول محدودة الطول، ولا يُنفَّذ منها شيء.
 */
export async function POST(req: NextRequest) {
  try {
    const chain = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
    const ip = req.headers.get("x-real-ip") || chain?.at(-1) || "unknown";
    const limit = await hitRateLimit(`clientlog:${ip}`, 30, 600).catch(() => ({ allowed: true }));
    if (!limit.allowed) return new Response(null, { status: 429 });
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return new Response(null, { status: 400 });
    const text = (k: string, n: number) => (typeof body[k] === "string" ? (body[k] as string).slice(0, n) : null);
    const kind = text("kind", 20) ?? "error";
    // السبب ورمز الحالة ومصدر الرد: للسجل وحده، ولا يراها العميل
    const status = Number(body.status);
    const details = {
      ...(isFailureCause(body.cause) ? { cause: body.cause } : {}),
      ...(Number.isInteger(status) && status >= 100 && status <= 599 ? { status } : {}),
      ...(text("server", 60) ? { server: text("server", 60) } : {}),
      ...(text("ray", 60) ? { ray: text("ray", 60) } : {}),
    };
    await writeLog({
      level: "error",
      source: "client",
      action: `client.${kind.replace(/[^a-z-]/gi, "")}`,
      outcome: "error",
      ...(await currentActor()),
      path: text("path", 300),
      message: text("message", 1000),
      digest: text("digest", 64),
      stack: text("stack", 4000),
      ip,
      userAgent: req.headers.get("user-agent"),
      metadata: Object.keys(details).length ? details : null,
    });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 204 });
  }
}
