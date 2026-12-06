import "server-only";

/** Cloudflare Turnstile: يُفعَّل فقط حين يُضبط المفتاحان (TURNSTILE_SITE_KEY و TURNSTILE_SECRET_KEY). */
export const turnstileSiteKey = () => process.env.TURNSTILE_SITE_KEY || null;
export const turnstileEnabled = () => !!process.env.TURNSTILE_SITE_KEY && !!process.env.TURNSTILE_SECRET_KEY;

export async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true; // غير مفعّل
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip && ip !== "unknown") body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch (err) {
    console.error("[turnstile] تعذّر التحقق", err);
    return false; // عند تعذّر التحقق نرفض (لا نفتح الباب)
  }
}
