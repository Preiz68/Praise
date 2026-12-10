import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { DEFAULT_DIFFICULTY_TIMINGS } from "@/lib/timing/difficulty";
import {
  ASSESSMENT_SECURITY_DOC_ID,
  DEFAULT_ASSESSMENT_SECURITY_CONFIG,
  normalizeAssessmentSecurityConfig,
} from "@/modules/assessment-security/config";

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
  assessmentSecurity: z
    .object({
      strictExitTermination: z.boolean().optional(),
      requireFullscreen: z.boolean().optional(),
      terminateOnFullscreenExit: z.boolean().optional(),
      enforceSingleSessionLock: z.boolean().optional(),
      shuffleQuestionsOnAllAttempts: z.boolean().optional(),
      shuffleOptionsOnAllAttempts: z.boolean().optional(),
      showWatermark: z.boolean().optional(),
      heartbeatTimeoutSeconds: z.number().int().min(30).max(600).optional(),
      exitGracePeriodSeconds: z.number().int().min(0).max(30).optional(),
      allowRetakeAfterTermination: z.boolean().optional(),
      applyToPracticeMode: z.boolean().optional(),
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

  if (!settings.some((s) => s.key === ASSESSMENT_SECURITY_DOC_ID)) {
    settings.push({
      key: ASSESSMENT_SECURITY_DOC_ID,
      value: { value: DEFAULT_ASSESSMENT_SECURITY_CONFIG },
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

  if (parsed.data.assessmentSecurity !== undefined) {
    const existingSecSnap = await db
      .collection("platform_settings")
      .doc(ASSESSMENT_SECURITY_DOC_ID)
      .get();
    const existingSec = existingSecSnap.exists
      ? (existingSecSnap.data()?.value as Record<string, unknown> | undefined)
      : undefined;
    const mergedSec = normalizeAssessmentSecurityConfig({
      ...(existingSec ?? {}),
      ...parsed.data.assessmentSecurity,
    });
    batch.set(db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID), {
      value: mergedSec,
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
