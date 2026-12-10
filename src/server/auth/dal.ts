import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db } from "@/server/db";
import { ADMIN_COOKIE, USER_COOKIE, readBehalf, readSessionId, type BehalfClaims } from "@/server/auth/session";

/**
 * طبقة الوصول للبيانات (DAL): الفحص الحقيقي للجلسة يتم هنا في كل صفحة وكل action،
 * وليس في proxy.ts الذي يكتفي بتحويل مبدئي.
 */
/**
 * جلسة العميل. userId هو ما يُكتب في قاعدة البيانات (قد يكون null في وضع النيابة إن كان البريد غير مسجل)،
 * و behalf غير فارغ حين يتصفح مشرف صفحات العميل ليرفع طلباً نيابةً عنه.
 */
export const getUserSession = cache(async () => {
  const token = (await cookies()).get(USER_COOKIE)?.value;
  const sid = await readSessionId(token, "USER");
  if (!sid) return behalfSession(await readBehalf(token));
  const session = await db.session.findUnique({
    where: { id: sid },
    include: { user: { include: { client: true } } },
  });
  if (!session || session.actor !== "USER" || session.revokedAt || session.expiresAt <= new Date()) return null;
  const user = session.user;
  if (!user || !user.isActive || !user.client.isActive) return null;
  return { sessionId: session.id, user, client: user.client, userId: user.id as string | null, behalf: null as BehalfClaims | null };
});

/** وضع النيابة: يتحقق من أن المشرف والعميل مفعّلان، ويعيد جلسة بشكل جلسة العميل نفسها. */
async function behalfSession(behalf: BehalfClaims | null) {
  if (!behalf) return null;
  const [admin, client, real] = await Promise.all([
    db.admin.findUnique({ where: { id: behalf.adminId }, select: { isActive: true } }),
    db.client.findUnique({ where: { id: behalf.clientId } }),
    behalf.userId ? db.user.findFirst({ where: { id: behalf.userId, clientId: behalf.clientId } }) : null,
  ]);
  if (!admin?.isActive || !client?.isActive) return null;
  const now = new Date();
  // البريد غير مسجل: مستخدم شكلي للعرض فقط. لا يُكتب user.id في قاعدة البيانات أبداً؛ يُستخدم userId
  const user = real ?? { id: "", clientId: client.id, email: behalf.notifyEmail, mobile: null, isActive: true, lastLoginAt: null, createdAt: now, updatedAt: now };
  return { sessionId: `behalf:${behalf.adminId}`, user: user as NonNullable<typeof real>, client, userId: real?.id ?? null, behalf: behalf as BehalfClaims | null };
}

export async function requireUser() {
  const s = await getUserSession();
  if (!s) redirect("/login");
  return s;
}

export const getAdminSession = cache(async () => {
  const sid = await readSessionId((await cookies()).get(ADMIN_COOKIE)?.value, "ADMIN");
  if (!sid) return null;
  const session = await db.session.findUnique({ where: { id: sid }, include: { admin: true } });
  if (!session || session.actor !== "ADMIN" || session.revokedAt || session.expiresAt <= new Date()) return null;
  const admin = session.admin;
  // تغيير كلمة المرور يلغي الجلسات الأقدم منه
  if (!admin || !admin.isActive || session.createdAt < admin.passwordChangedAt) return null;
  return { sessionId: session.id, admin };
});

export async function requireAdmin() {
  const s = await getAdminSession();
  // جلسة منتهية أو كوكي مزوّر: 404 بدل التوجيه حتى لا ينكشف رابط الدخول السري
  if (!s) notFound();
  return s;
}

export const isSuperAdmin = (admin: { role: string }) => admin.role === "SUPER_ADMIN";

/** تفعيل الحسابات وتعطيلها للمشرف الرئيسي وحده. */
export async function requireSuperAdmin() {
  const s = await requireAdmin();
  if (!isSuperAdmin(s.admin)) notFound();
  return s;
}
