import { cache } from "react";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { Profile } from "@/types/domain";

export interface AuthenticatedContext {
  userId: string;
  profile: Profile;
}

export const SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
];

function getBackendBaseUrl(): string {
  return (
    process.env.BACKEND_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:4000"
  ).replace(/\/+$/, "");
}

async function resolveSessionProfileUncached(): Promise<AuthenticatedContext | null> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  if (!cookieHeader) {
    return null;
  }

  try {
    const res = await fetch(`${getBackendBaseUrl()}/api/profile`, {
      method: "GET",
      headers: { cookie: cookieHeader },
      cache: "no-store",
    });

    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as { profile?: Profile };
    if (!data.profile) {
      return null;
    }

    return {
      userId: data.profile.id,
      profile: data.profile,
    };
  } catch {
    return null;
  }
}

export const getCurrentSessionProfile = cache(resolveSessionProfileUncached);

export async function requireActiveUser(): Promise<
  { ctx: AuthenticatedContext; errorResponse?: never } | { ctx?: never; errorResponse: NextResponse }
> {
  const ctx = await getCurrentSessionProfile();
  if (!ctx) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }
  if (!ctx.profile.is_active) {
    return {
      errorResponse: NextResponse.json(
        { error: "Account is deactivated", code: "ACCOUNT_INACTIVE" },
        { status: 403 }
      ),
    };
  }
  return { ctx };
}

export async function requireAdmin(): Promise<
  { ctx: AuthenticatedContext; errorResponse?: never } | { ctx?: never; errorResponse: NextResponse }
> {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth;

  if (auth.ctx.profile.role !== "admin") {
    return {
      errorResponse: NextResponse.json(
        { error: "Administrator access required", code: "FORBIDDEN" },
        { status: 403 }
      ),
    };
  }
  return { ctx: auth.ctx };
}
