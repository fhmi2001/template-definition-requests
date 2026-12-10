import "server-only";
import { cookies, headers } from "next/headers";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { ADMIN_COOKIE, USER_COOKIE, getPendingOtpEmail, readBehalf, readSessionId } from "@/server/auth/session";

/**
 * سجل التشغيل التفصيلي (جدول app_logs): يُكتب فيه كل إجراء ونتيجته وكل خطأ.
 * قاعدتان لا تُكسران:
 *  1) التسجيل لا يعطّل العميل أبداً: أي فشل في الكتابة (حتى غياب الجدول قبل تطبيق الترحيل) يُبتلع.
 *  2) لا تُسجَّل الأسرار: لا رمز التحقق، ولا كلمات المرور، ولا محتوى الحقول؛ من النموذج تُسجَّل أسماء الحقول فقط
 *     (والبريد، واسم الملف وحجمه) لأنها ما يلزم لتتبّع الشكوى.
 */
export type LogEntry = {
  level: "info" | "warn" | "error";
  source: "action" | "server" | "client";
  action: string;
  outcome: "ok" | "rejected" | "redirect" | "error";
  actor?: "USER" | "ADMIN" | "BEHALF" | "ANON";
  email?: string | null;
  userId?: string | null;
  clientId?: string | null;
  adminId?: string | null;
  path?: string | null;
  message?: string | null;
  digest?: string | null;
  stack?: string | null;
  durationMs?: number | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
};

const cut = (v: string | null | undefined, n: number) => (v ? v.slice(0, n) : null);

export async function writeLog(e: LogEntry): Promise<void> {
  try {
    await db.appLog.create({
      data: {
        level: e.level,
        source: e.source,
        action: e.action.slice(0, 80),
        outcome: e.outcome,
        actor: e.actor ?? "ANON",
        email: cut(e.email, 254),
        userId: e.userId ?? null,
        clientId: e.clientId ?? null,
        adminId: e.adminId ?? null,
        path: cut(e.path, 300),
        message: cut(e.message, 1000),
        digest: cut(e.digest, 64),
        stack: cut(e.stack, 4000),
        durationMs: e.durationMs ?? null,
        ipAddress: cut(e.ip, 45),
        userAgent: cut(e.userAgent, 300),
        metadata: (e.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    console.error("[app-log] تعذّر تسجيل الحدث", e.action, err);
  }
}

type Who = Pick<LogEntry, "actor" | "email" | "userId" | "clientId" | "adminId">;

/**
 * من ينفّذ الطلب الحالي، من الكوكيز مباشرة (استعلام خفيف واحد) حتى لا يتأثر التسجيل بأي خلل في بقية النظام.
 * قبل الدخول: البريد الذي ينتظر رمز التحقق إن وُجد.
 */
export async function currentActor(): Promise<Who> {
  try {
    const store = await cookies();
    const userToken = store.get(USER_COOKIE)?.value;
    const behalf = await readBehalf(userToken);
    if (behalf) return { actor: "BEHALF", email: behalf.notifyEmail, userId: behalf.userId, clientId: behalf.clientId, adminId: behalf.adminId };
    const sid = await readSessionId(userToken, "USER");
    if (sid) {
      const s = await db.session.findUnique({ where: { id: sid }, select: { user: { select: { id: true, email: true, clientId: true } } } });
      if (s?.user) return { actor: "USER", email: s.user.email, userId: s.user.id, clientId: s.user.clientId };
    }
    const adminSid = await readSessionId(store.get(ADMIN_COOKIE)?.value, "ADMIN");
    if (adminSid) {
      const s = await db.session.findUnique({ where: { id: adminSid }, select: { admin: { select: { id: true, email: true, username: true } } } });
      if (s?.admin) return { actor: "ADMIN", adminId: s.admin.id, email: s.admin.email ?? s.admin.username };
    }
    return { actor: "ANON", email: await getPendingOtpEmail() };
  } catch {
    return { actor: "ANON" };
  }
}

export async function requestContext(): Promise<Pick<LogEntry, "ip" | "userAgent" | "path">> {
  try {
    const h = await headers();
    const chain = h.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
    let path: string | null = null;
    try {
      const ref = h.get("referer");
      if (ref) path = new URL(ref).pathname;
    } catch {
      path = null;
    }
    return { ip: h.get("x-real-ip") || chain?.at(-1) || null, userAgent: h.get("user-agent"), path };
  } catch {
    return {};
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ما يُسجَّل من مدخلات الإجراء: المعرّفات، أسماء الحقول، البريد، واسم الملف وحجمه. لا قيم أخرى. */
function describeArgs(args: unknown[]): { email: string | null; metadata: Record<string, unknown> } {
  const ids: string[] = [];
  const meta: Record<string, unknown> = {};
  let email: string | null = null;
  for (const a of args) {
    if (typeof a === "string" && UUID.test(a)) ids.push(a);
    else if (typeof FormData !== "undefined" && a instanceof FormData) {
      const fields: string[] = [];
      const files: { field: string; name: string; size: number; type: string }[] = [];
      for (const [k, v] of a.entries()) {
        if (k.startsWith("$ACTION")) continue;
        if (typeof v === "string") {
          if (!fields.includes(k)) fields.push(k);
          if (k === "email" || k === "notifyEmail") email = v.trim().toLowerCase().slice(0, 254);
          if ((k === "draftId" || k === "clientId" || k === "senderId") && UUID.test(v)) meta[k] = v;
        } else {
          files.push({ field: k, name: v.name.slice(0, 200), size: v.size, type: v.type.slice(0, 80) });
        }
      }
      meta.fields = fields;
      if (files.length) meta.files = files;
    }
  }
  if (ids.length) meta.ids = ids;
  return { email, metadata: meta };
}

/** redirect() و notFound() تُرمى كأخطاء خاصة: ليست أعطالاً. */
function controlFlow(err: unknown): { outcome: "redirect" | "rejected"; message: string } | null {
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest?: unknown }).digest) : "";
  if (digest.startsWith("NEXT_REDIRECT")) return { outcome: "redirect", message: digest.split(";")[2] ?? "" };
  if (digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") || digest === "NEXT_NOT_FOUND") return { outcome: "rejected", message: digest };
  return null;
}

/**
 * يشغّل إجراء خادم ويسجّل ما حدث: نجاح، رفض برسالة للعميل، تحويل إلى صفحة أخرى، أو خطأ (مع تفاصيله).
 * النتيجة والأخطاء تُعاد كما هي تماماً: التسجيل لا يغيّر سلوك الإجراء.
 * quiet: للإجراءات المتكررة تلقائياً (الحفظ التلقائي، خطوات الفحص): لا يُسجَّل نجاحها، ويُسجَّل الرفض والخطأ فقط.
 */
export async function runLogged<R>(action: string, args: unknown[], fn: () => Promise<R>, opts: { quiet?: boolean } = {}): Promise<R> {
  const t0 = Date.now();
  let seen: ReturnType<typeof describeArgs> = { email: null, metadata: {} };
  try {
    seen = describeArgs(args);
  } catch {
    // لا شيء: وصف المدخلات اختياري
  }
  // من ينفّذ يُقرأ قبل التنفيذ: الدخول والخروج يغيّران الكوكيز
  const before = await currentActor();
  const record = async (patch: Pick<LogEntry, "level" | "outcome"> & Partial<LogEntry>) => {
    const after = patch.outcome === "error" || before.actor !== "ANON" ? before : await currentActor();
    const who = after.actor !== "ANON" ? after : before;
    await writeLog({
      source: "action",
      action,
      ...who,
      email: who.email ?? seen.email,
      ...(await requestContext()),
      durationMs: Date.now() - t0,
      metadata: Object.keys(seen.metadata).length ? seen.metadata : null,
      ...patch,
    });
  };
  try {
    const result = await fn();
    const state = result as { error?: unknown; ok?: unknown } | null | undefined;
    const rejected = state && typeof state === "object" && typeof state.error === "string" && state.ok !== true ? state.error : null;
    if (rejected) await record({ level: "warn", outcome: "rejected", message: rejected });
    else if (!opts.quiet) await record({ level: "info", outcome: "ok" });
    return result;
  } catch (err) {
    const flow = controlFlow(err);
    if (flow) await record({ level: "info", outcome: flow.outcome, message: flow.message });
    else {
      const e = err instanceof Error ? err : new Error(String(err));
      await record({ level: "error", outcome: "error", message: `${e.name}: ${e.message}`, stack: e.stack ?? null, digest: (err as { digest?: string })?.digest ?? null });
    }
    throw err;
  }
}
