import { cache } from "react";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb, SESSION_COOKIE_NAME } from "@/lib/firebase/admin";
import type { Profile } from "@/types/domain";

export interface AuthenticatedContext {
  userId: string;
  profile: Profile;
}

async function resolveSessionProfileUncached(): Promise<AuthenticatedContext | null> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionCookie) {
    return null;
  }

  try {
    const decoded = await getAdminAuth().verifySessionCookie(sessionCookie, true);
    const snap = await getAdminDb().collection("profiles").doc(decoded.uid).get();
    if (!snap.exists) {
      return null;
    }
    const data = snap.data() as Omit<Profile, "id">;
    return {
      userId: decoded.uid,
      profile: {
        id: snap.id,
        ...data,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Request-memoized session resolution so layouts and nested Server Components
 * verify the session cookie and read the profile document at most once per request.
 */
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

export async function logAdminAudit(params: {
  adminId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
}) {
  await getAdminDb().collection("admin_audit_logs").add({
    admin_id: params.adminId,
    action: params.action,
    target_type: params.targetType,
    target_id: params.targetId ?? null,
    details: params.details ?? {},
    created_at: new Date().toISOString(),
  });
}
