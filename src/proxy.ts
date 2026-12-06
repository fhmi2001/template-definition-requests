import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_LOGIN_ROUTE, adminLoginPath } from "@/lib/admin-path";

/** صفحة 404 عادية: لا نكشف أن هناك لوحة إدارة خلف هذا المسار. */
const notFound = (request: NextRequest) => NextResponse.rewrite(new URL("/_admin-not-found", request.url), { status: 404 });

/**
 * تحويل مبدئي سريع فقط. التحقق الحقيقي من الجلسة يتم في الصفحات والـ actions عبر src/server/auth/dal.ts.
 * - رابط الأدمن السري يُعرض من صفحة /admin/login دون تغيير العنوان.
 * - من لا يملك جلسة أدمن يرى 404 في كل مسارات /admin، فلا يُوجَّه إلى صفحة الدخول.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/admin")) {
    const loginPath = adminLoginPath();
    const hidden = loginPath !== ADMIN_LOGIN_ROUTE;
    if (hidden && pathname === loginPath) return NextResponse.rewrite(new URL(ADMIN_LOGIN_ROUTE, request.url));
    if (pathname === ADMIN_LOGIN_ROUTE) return hidden ? notFound(request) : NextResponse.next();
    // الرابط السري مفعّل: 404 حتى لا نكشف اللوحة. غير مفعّل: صفحة الدخول معروفة أصلاً، فنحوّل إليها
    // (إعادة الكتابة إلى صفحة 404 تفشل بخطأ 500 خلف proxy يرسل X-Forwarded-Proto: https).
    if (!request.cookies.has("tdr_admin")) {
      return hidden ? notFound(request) : NextResponse.redirect(new URL(ADMIN_LOGIN_ROUTE, request.url));
    }
  }

  if ((pathname.startsWith("/home") || pathname.startsWith("/start") || pathname.startsWith("/request")) && !request.cookies.has("tdr_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin", "/admin/:path*", "/home/:path*", "/start", "/request/:path*", "/requests"],
};
