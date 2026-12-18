import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
];

function isCrossOriginMutatingApiRequest(request: NextRequest): boolean {
  if (!request.nextUrl.pathname.startsWith("/api/")) return false;
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return true;
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (!originHeader) return false;

  let originHost: string;
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    return true;
  }

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const hostHeader = request.headers.get("host")?.trim().toLowerCase();
  const nextUrlHost = request.nextUrl.host.toLowerCase();

  let configuredAppHost: string | null = null;
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      configuredAppHost = new URL(process.env.NEXT_PUBLIC_APP_URL).host.toLowerCase();
    } catch {
      configuredAppHost = null;
    }
  }
  const vercelUrl = process.env.VERCEL_URL?.trim().toLowerCase() || null;
  const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim().toLowerCase() || null;
  const vercelBranchUrl = process.env.VERCEL_BRANCH_URL?.trim().toLowerCase() || null;

  const allowedHosts = new Set(
    [
      forwardedHost,
      hostHeader,
      nextUrlHost,
      configuredAppHost,
      vercelUrl,
      vercelProdUrl,
      vercelBranchUrl,
    ].filter((h): h is string => Boolean(h))
  );

  return allowedHosts.size > 0 && !allowedHosts.has(originHost);
}

export async function proxy(request: NextRequest) {
  if (isCrossOriginMutatingApiRequest(request)) {
    return NextResponse.json(
      {
        error: "Cross-origin state-mutating request rejected.",
        code: "FORBIDDEN",
      },
      { status: 403 }
    );
  }

  const pathname = request.nextUrl.pathname;
  const hasSessionCookie = SESSION_COOKIE_NAMES.some((name) =>
    Boolean(request.cookies.get(name)?.value)
  );

  const isProtectedRoute =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/study") ||
    pathname.startsWith("/notes") ||
    pathname.startsWith("/onboarding") ||
    pathname.startsWith("/subjects") ||
    pathname.startsWith("/quizzes") ||
    pathname.startsWith("/topics") ||
    pathname.startsWith("/history") ||
    pathname.startsWith("/practice") ||
    pathname.startsWith("/profile") ||
    pathname.startsWith("/arena") ||
    pathname.startsWith("/analytics") ||
    pathname.startsWith("/rankings") ||
    pathname.startsWith("/admin");

  if (!hasSessionCookie && isProtectedRoute) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.search = "";
    const intendedTarget = `${pathname}${request.nextUrl.search}`;
    redirectUrl.searchParams.set("next", intendedTarget);
    return NextResponse.redirect(redirectUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
