import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebase/admin";
import { createProtectedRoute } from "@/lib/http/handler";
import { updateProfileSchema } from "@/lib/validation/schemas";
import { getAdminDb } from "@/lib/firebase/admin";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/profile",
  },
  async ({ auth }) => {
    return NextResponse.json({
      profile: {
        id: auth.profile.id,
        email: auth.profile.email,
        full_name: auth.profile.full_name,
        role: auth.profile.role,
        is_active: auth.profile.is_active,
        created_at: auth.profile.created_at,
      },
    });
  }
);

export const PATCH = createProtectedRoute(
  {
    auth: "user",
    routeName: "PATCH /api/profile",
    rateLimit: { keyPrefix: "profile-update", maxRequests: 15, windowMs: 60_000 },
    bodySchema: updateProfileSchema,
  },
  async ({ auth, body }) => {
    const db = getAdminDb();
    const ref = db.collection("profiles").doc(auth.userId);
    await ref.update({
      full_name: body.fullName,
      updated_at: new Date().toISOString(),
    });
    await getAdminAuth()
      .updateUser(auth.userId, { displayName: body.fullName })
      .catch(() => {});

    const updated = await ref.get();
    const data = updated.data();

    return NextResponse.json({
      profile: {
        id: updated.id,
        email: data?.email,
        full_name: data?.full_name,
        role: data?.role,
        is_active: data?.is_active,
        created_at: data?.created_at,
      },
    });
  }
);
