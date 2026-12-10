/** عند بدء الخادم: يبدأ صندوق إشعارات الطلبات (التجميع وإيقاف الإرسال عند نفاد الحصة) — Kairo t7fv7wm9. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { ensureOutboxSweeper } = await import("@/server/email/outbox");
  ensureOutboxSweeper();
}

/**
 * يلتقط كل خطأ غير معالَج في الخادم (صفحة، إجراء، مسار API) ويكتبه في سجل التشغيل
 * مع رقم الخطأ (digest) نفسه الذي يظهر للعميل في صفحة الخطأ، فيمكن الوصول منه إلى السبب.
 */
export async function onRequestError(
  err: unknown,
  request: { path: string; method: string; headers: Record<string, string | string[] | undefined> },
  context: { routerKind?: string; routePath?: string; routeType?: string; renderSource?: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { writeLog, currentActor } = await import("@/server/app-log");
    const e = err instanceof Error ? err : new Error(String(err));
    const header = (k: string) => {
      const v = request.headers[k];
      return Array.isArray(v) ? v[0] : (v ?? null);
    };
    const chain = header("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
    await writeLog({
      level: "error",
      source: "server",
      action: `${request.method} ${context.routePath ?? request.path}`,
      outcome: "error",
      ...(await currentActor()),
      path: request.path,
      message: `${e.name}: ${e.message}`,
      stack: e.stack ?? null,
      digest: (err as { digest?: string })?.digest ?? null,
      ip: header("x-real-ip") || chain?.at(-1) || null,
      userAgent: header("user-agent"),
      metadata: { routeType: context.routeType ?? null, renderSource: context.renderSource ?? null, routerKind: context.routerKind ?? null },
    });
  } catch (logErr) {
    console.error("[app-log] تعذّر تسجيل خطأ الخادم", logErr);
  }
}
