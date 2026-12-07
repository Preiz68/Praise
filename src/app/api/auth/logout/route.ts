import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import {
  buildSessionCookieOptions,
  getAdminAuth,
  SESSION_COOKIE_NAME,
} from "@/lib/firebase/admin";
import { createPublicRoute } from "@/lib/http/handler";
import { sanitizeRedirectPath } from "@/lib/security/redirect";

async function clearSessionAndRevoke() {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (sessionCookie) {
    try {
      const decoded = await getAdminAuth().verifySessionCookie(sessionCookie);
      await getAdminAuth().revokeRefreshTokens(decoded.uid);
    } catch {
      // Ignore invalid/expired cookies during logout
    }
  }
}

export const POST = createPublicRoute(
  {
    routeName: "POST /api/auth/logout",
    rateLimit: { keyPrefix: "auth-logout", maxRequests: 30, windowMs: 60_000 },
  },
  async () => {
    await clearSessionAndRevoke();
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0));
    return response;
  }
);

/**
 * Server-side stale/revoked session cleanup endpoint.
 * Used when a Server Component layout detects an expired, revoked, or deactivated `__session`
 * cookie (where RSC cannot mutate cookies directly) to clear `__session` cleanly via HTTP Set-Cookie
 * and redirect to `/login` without loops.
 */
export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const reason = request.nextUrl.searchParams.get("reason");
  const nextParam = request.nextUrl.searchParams.get("next");

  if (sessionCookie && reason === "account_inactive") {
    try {
      const decoded = await getAdminAuth().verifySessionCookie(sessionCookie);
      await getAdminAuth().revokeRefreshTokens(decoded.uid);
    } catch {
      // Ignore invalid cookies
    }
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";

  if (reason === "account_inactive") {
    loginUrl.searchParams.set("error", "account_inactive");
  } else if (reason === "session_expired") {
    loginUrl.searchParams.set("error", "session_expired");
  }

  if (nextParam) {
    const safeNext = sanitizeRedirectPath(nextParam, "");
    if (safeNext) {
      loginUrl.searchParams.set("next", safeNext);
    }
  }

  const response = NextResponse.redirect(loginUrl);
  response.cookies.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
