import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds, mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import {
  adminToggleStudentSchema,
  adminUnlockOverrideSchema,
  uuidSchema,
} from "@/lib/validation/schemas";
import { getStudentDashboardAnalytics } from "@/modules/performance-analytics/service";
import { purgeUserConnectedData } from "@/modules/users/cleanup";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }

  const db = getAdminDb();
  const studentSnap = await db.collection("profiles").doc(id).get();
  if (!studentSnap.exists) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  const [analytics, unlocksSnap, attemptsSnap] = await Promise.all([
    getStudentDashboardAnalytics(id),
    db.collection("permanent_topic_unlocks").where("student_id", "==", id).get(),
    db.collection("assessment_attempts").where("student_id", "==", id).get(),
  ]);

  const rawUnlocks = mapSnapDocs(unlocksSnap.docs).sort((a, b) =>
    String(b.unlocked_at ?? "").localeCompare(String(a.unlocked_at ?? ""))
  );

  const rawAttempts = mapSnapDocs(attemptsSnap.docs)
    .sort((a, b) => String(b.started_at ?? "").localeCompare(String(a.started_at ?? "")))
    .slice(0, 50);

  const [subjectMap, topicMap] = await Promise.all([
    fetchDocsByIds<{ title: string }>(db.collection("subjects"), [
      ...rawUnlocks.map((u) => String(u.subject_id)),
      ...rawAttempts.map((a) => String(a.subject_id)),
    ]),
    fetchDocsByIds<{ title: string }>(db.collection("topics"), [
      ...rawUnlocks.map((u) => String(u.topic_id)),
      ...rawAttempts.map((a) => String(a.topic_id)),
    ]),
  ]);

  return NextResponse.json({
    student: { id: studentSnap.id, ...studentSnap.data() },
    analytics,
    unlocks: rawUnlocks.map((u) => ({
      ...u,
      subjects: subjectMap.get(String(u.subject_id)) ?? null,
      topics: topicMap.get(String(u.topic_id)) ?? null,
    })),
    attempts: rawAttempts.map((a) => ({
      ...a,
      subjects: subjectMap.get(String(a.subject_id)) ?? null,
      topics: topicMap.get(String(a.topic_id)) ?? null,
    })),
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const db = getAdminDb();

  if (typeof body === "object" && body !== null && "isActive" in body) {
    const parsed = adminToggleStudentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid status payload" }, { status: 400 });
    }

    const ref = db.collection("profiles").doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.role !== "student") {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    await ref.update({
      is_active: parsed.data.isActive,
      updated_at: new Date().toISOString(),
    });
    await getAdminAuth().updateUser(id, { disabled: !parsed.data.isActive });
    if (!parsed.data.isActive) {
      // Immediately invalidate any existing 5-day __session cookies and refresh tokens
      await getAdminAuth().revokeRefreshTokens(id).catch(() => {});
    }

    await logAdminAudit({
      adminId: auth.ctx.userId,
      action: parsed.data.isActive ? "student.activate" : "student.deactivate",
      targetType: "profile",
      targetId: id,
      details: { reason: parsed.data.reason ?? "" },
    });

    return NextResponse.json({ student: { id, is_active: parsed.data.isActive } });
  }

  const parsedOverride = adminUnlockOverrideSchema.safeParse({
    ...(typeof body === "object" && body !== null ? body : {}),
    studentId: id,
  });

  if (!parsedOverride.success) {
    return NextResponse.json(
      { error: parsedOverride.error.issues[0]?.message ?? "Invalid override payload" },
      { status: 400 }
    );
  }

  const { subjectId, topicId, action, reason } = parsedOverride.data;
  const unlockRef = db.collection("permanent_topic_unlocks").doc(`${id}__${topicId}`);

  if (action === "grant") {
    await unlockRef.set(
      {
        student_id: id,
        subject_id: subjectId,
        topic_id: topicId,
        unlocked_by_attempt_id: null,
        unlock_source: "admin_override",
        unlocked_at: new Date().toISOString(),
      },
      { merge: true }
    );
  } else {
    await unlockRef.delete();
  }

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: `progression.unlock_${action}`,
    targetType: "permanent_topic_unlock",
    targetId: topicId,
    details: { studentId: id, subjectId, topicId, reason },
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }
  if (id === auth.ctx.userId) {
    return NextResponse.json({ error: "Cannot delete your own admin account" }, { status: 400 });
  }

  const db = getAdminDb();
  const ref = db.collection("profiles").doc(id);
  const snap = await ref.get();
  if (snap.exists && snap.data()?.role !== "student") {
    return NextResponse.json({ error: "Only student accounts can be deleted here" }, { status: 403 });
  }

  // Delete Firebase Auth user if still present (ignore user-not-found)
  await getAdminAuth()
    .deleteUser(id)
    .catch((err: { code?: string }) => {
      if (err?.code !== "auth/user-not-found") throw err;
    });

  if (snap.exists) {
    await ref.delete();
  }

  const cleanup = await purgeUserConnectedData([id]);

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "student.delete",
    targetType: "profile",
    targetId: id,
    details: {
      email: snap.data()?.email ?? null,
      purgedRecords: cleanup.deletedCount,
    },
  });

  return NextResponse.json({
    ok: true,
    deletedRecords: cleanup.deletedCount,
    errors: cleanup.errors,
  });
}
