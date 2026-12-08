import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { DEFAULT_DIFFICULTY_TIMINGS } from "@/lib/timing/difficulty";

const settingsUpdateSchema = z.object({
  maxHeartbeatCapSeconds: z.number().int().min(15).max(120).optional(),
  inactivityTimeoutSeconds: z.number().int().min(30).max(300).optional(),
  difficultyTimings: z
    .object({
      easy: z.number().int().min(5).max(3600),
      medium: z.number().int().min(5).max(3600),
      hard: z.number().int().min(5).max(3600),
      very_hard: z.number().int().min(5).max(3600),
    })
    .optional(),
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

  if (!settings.some((s) => s.key === "difficulty_timings")) {
    settings.push({
      key: "difficulty_timings",
      value: { value: DEFAULT_DIFFICULTY_TIMINGS },
      updated_at: null,
    });
  }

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

  if (parsed.data.maxHeartbeatCapSeconds !== undefined) {
    batch.set(db.collection("platform_settings").doc("max_heartbeat_cap_seconds"), {
      value: parsed.data.maxHeartbeatCapSeconds,
      updated_by: auth.ctx.userId,
      updated_at: now,
    });
  }

  if (parsed.data.inactivityTimeoutSeconds !== undefined) {
    batch.set(db.collection("platform_settings").doc("inactivity_timeout_seconds"), {
      value: parsed.data.inactivityTimeoutSeconds,
      updated_by: auth.ctx.userId,
      updated_at: now,
    });
  }

  if (parsed.data.difficultyTimings !== undefined) {
    batch.set(db.collection("platform_settings").doc("difficulty_timings"), {
      value: parsed.data.difficultyTimings,
      updated_by: auth.ctx.userId,
      updated_at: now,
    });
  }

  await batch.commit();

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "platform_settings.update",
    targetType: "platform_settings",
    details: parsed.data,
  });

  return NextResponse.json({ ok: true });
}
