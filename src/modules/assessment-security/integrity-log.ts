import { getAdminDb } from "@/lib/firebase/admin";

export type IntegrityEventType =
  | "ASSESSMENT_STARTED"
  | "APP_OR_TAB_EXIT"
  | "FULLSCREEN_EXIT"
  | "NAVIGATION_ATTEMPT"
  | "SESSION_CONFLICT"
  | "HEARTBEAT_EXPIRED"
  | "CONNECTION_LOST"
  | "CONNECTION_RESTORED"
  | "DISPLAY_CAPTURE_DETECTED"
  | "ASSESSMENT_SUBMITTED"
  | "ASSESSMENT_EXPIRED"
  | "ASSESSMENT_TERMINATED";

export interface IntegrityEventRecord {
  id: string;
  student_id: string;
  assessment_id: string;
  attempt_id: string;
  session_id: string | null;
  event_type: IntegrityEventType;
  timestamp: string;
  metadata: Record<string, string | number | boolean | null>;
}

export async function recordIntegrityEvent(params: {
  studentId: string;
  assessmentId: string;
  attemptId: string;
  sessionId?: string | null;
  eventType: IntegrityEventType;
  metadata?: Record<string, string | number | boolean | null>;
  tx?: FirebaseFirestore.Transaction;
}) {
  const db = getAdminDb();
  const ref = db.collection("assessment_integrity_events").doc();
  const payload: IntegrityEventRecord = {
    id: ref.id,
    student_id: params.studentId,
    assessment_id: params.assessmentId,
    attempt_id: params.attemptId,
    session_id: params.sessionId ?? null,
    event_type: params.eventType,
    timestamp: new Date().toISOString(),
    metadata: params.metadata ?? {},
  };

  if (params.tx) {
    params.tx.set(ref, payload);
  } else {
    await ref.set(payload);
  }

  return payload;
}

export async function listRecentIntegrityEvents(limitCount = 100): Promise<IntegrityEventRecord[]> {
  const db = getAdminDb();
  const snap = await db.collection("assessment_integrity_events").get();
  return snap.docs
    .map((d) => d.data() as IntegrityEventRecord)
    .sort((a, b) => String(b.timestamp ?? "").localeCompare(String(a.timestamp ?? "")))
    .slice(0, limitCount);
}
