import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";

const settingsUpdateSchema = z.object({
  maxHeartbeatCapSeconds: z.number().int().min(15).max(120),
  inactivityTimeoutSeconds: z.number().int().min(30).max(300),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const snap = await getAdminDb().collection("platform_settings").get();
  const settings = snap.docs.map((d) => ({
    key: d.id,
    value: { value: d.data().value },
    updated_at: d.data().updated_at,
  }));

  return NextResponse.json({ settings });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = settingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  const db = getAdminDb();
  const now = new Date().toISOString();
  const batch = db.batch();

  batch.set(db.collection("platform_settings").doc("max_heartbeat_cap_seconds"), {
    value: parsed.data.maxHeartbeatCapSeconds,
    updated_by: auth.ctx.userId,
    updated_at: now,
  });

  batch.set(db.collection("platform_settings").doc("inactivity_timeout_seconds"), {
    value: parsed.data.inactivityTimeoutSeconds,
    updated_by: auth.ctx.userId,
    updated_at: now,
  });

  await batch.commit();

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "platform_settings.update",
    targetType: "platform_settings",
    details: parsed.data,
  });

  return NextResponse.json({ ok: true });
}
