import { NextResponse, type NextRequest } from "next/server";
import { requireActiveUser } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { updateProfileSchema } from "@/lib/validation/schemas";

export async function GET() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  return NextResponse.json({
    profile: {
      id: auth.ctx.profile.id,
      email: auth.ctx.profile.email,
      full_name: auth.ctx.profile.full_name,
      role: auth.ctx.profile.role,
      is_active: auth.ctx.profile.is_active,
      created_at: auth.ctx.profile.created_at,
    },
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  const db = getAdminDb();
  const ref = db.collection("profiles").doc(auth.ctx.userId);
  await ref.update({
    full_name: parsed.data.fullName,
    updated_at: new Date().toISOString(),
  });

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
