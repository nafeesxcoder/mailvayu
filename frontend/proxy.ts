import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/cookie";

/** A quick redirect for visitors with no session cookie. The real check is requireUser() in each page. */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) return NextResponse.redirect(new URL("/login", request.url));
}

export const config = { matcher: ["/dashboard/:path*", "/campaigns/:path*", "/contacts/:path*", "/settings/:path*", "/inbox/:path*", "/billing/:path*", "/team/:path*", "/sent/:path*", "/mail/:path*", "/accounts/:path*", "/admin/:path*", "/support/:path*"] };
