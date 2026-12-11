import { getAdminDb } from "@/lib/firebase/admin";

export type IntegrityEventSource = "camera" | "audio" | "browser" | "system";
export type ConfidenceCategory = "low" | "medium" | "high";
export type SensorReliability = "reliable" | "degraded" | "unavailable";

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
  | "ASSESSMENT_TERMINATED"
  // Camera monitoring events
  | "SUSTAINED_HEAD_DEVIATION"
  | "REPEATED_HEAD_TURNS"
  | "SUSTAINED_GAZE_DEVIATION"
  | "REPEATED_GAZE_DEVIATION"
  | "FACE_ABSENCE"
  | "MULTIPLE_FACES_PRESENT"
  | "CAMERA_OBSTRUCTION"
  | "CAMERA_INTERRUPTED"
  | "POOR_LIGHTING"
  // Audio monitoring events
  | "SUSTAINED_SPEECH_ACTIVITY"
  | "REPEATED_SPEECH_ACTIVITY"
  | "POSSIBLE_MULTIPLE_VOICES"
  | "MICROPHONE_INTERRUPTED"
  // Reliability / unavailability
  | "MONITORING_UNAVAILABLE"
  | "MONITORING_CONSENT_RECORDED";

export interface IntegrityEventRecord {
  id: string;
  student_id: string;
  assessment_id: string;
  attempt_id: string;
  session_id: string | null;
  event_type: IntegrityEventType;
  source: IntegrityEventSource;
  timestamp: string;
  start_timestamp: string;
  end_timestamp: string;
  duration_ms: number;
  frequency: number;
  confidence: ConfidenceCategory;
  reliability: SensorReliability;
  is_repeated: boolean;
  corroborated: boolean;
  conditions: string | null;
  dedupe_key: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

export function inferEventSource(eventType: IntegrityEventType): IntegrityEventSource {
  switch (eventType) {
    case "SUSTAINED_HEAD_DEVIATION":
    case "REPEATED_HEAD_TURNS":
    case "SUSTAINED_GAZE_DEVIATION":
    case "REPEATED_GAZE_DEVIATION":
    case "FACE_ABSENCE":
    case "MULTIPLE_FACES_PRESENT":
    case "CAMERA_OBSTRUCTION":
    case "CAMERA_INTERRUPTED":
    case "POOR_LIGHTING":
      return "camera";
    case "SUSTAINED_SPEECH_ACTIVITY":
    case "REPEATED_SPEECH_ACTIVITY":
    case "POSSIBLE_MULTIPLE_VOICES":
    case "MICROPHONE_INTERRUPTED":
      return "audio";
    case "ASSESSMENT_STARTED":
    case "ASSESSMENT_SUBMITTED":
    case "ASSESSMENT_EXPIRED":
    case "ASSESSMENT_TERMINATED":
    case "HEARTBEAT_EXPIRED":
    case "SESSION_CONFLICT":
    case "MONITORING_UNAVAILABLE":
    case "MONITORING_CONSENT_RECORDED":
      return "system";
    default:
      return "browser";
  }
}

export async function recordIntegrityEvent(params: {
  studentId: string;
  assessmentId: string;
  attemptId: string;
  sessionId?: string | null;
  eventType: IntegrityEventType;
  source?: IntegrityEventSource;
  startTimestamp?: string;
  endTimestamp?: string;
  durationMs?: number;
  frequency?: number;
  confidence?: ConfidenceCategory;
  reliability?: SensorReliability;
  isRepeated?: boolean;
  corroborated?: boolean;
  conditions?: string | null;
  dedupeKey?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  tx?: FirebaseFirestore.Transaction;
}): Promise<IntegrityEventRecord> {
  const db = getAdminDb();
  const now = new Date().toISOString();
  const docRef = params.dedupeKey
    ? db
        .collection("assessment_integrity_events")
        .doc(`${params.attemptId}__${params.dedupeKey}`)
    : db.collection("assessment_integrity_events").doc();

  const payload: IntegrityEventRecord = {
    id: docRef.id,
    student_id: params.studentId,
    assessment_id: params.assessmentId,
    attempt_id: params.attemptId,
    session_id: params.sessionId ?? null,
    event_type: params.eventType,
    source: params.source ?? inferEventSource(params.eventType),
    timestamp: now,
    start_timestamp: params.startTimestamp ?? now,
    end_timestamp: params.endTimestamp ?? now,
    duration_ms: Math.max(0, Math.round(params.durationMs ?? 0)),
    frequency: Math.max(1, Math.round(params.frequency ?? 1)),
    confidence: params.confidence ?? "medium",
    reliability: params.reliability ?? "reliable",
    is_repeated: Boolean(params.isRepeated),
    corroborated: Boolean(params.corroborated),
    conditions: params.conditions ?? null,
    dedupe_key: params.dedupeKey ?? null,
    metadata: params.metadata ?? {},
  };

  if (params.tx) {
    params.tx.set(docRef, payload);
  } else {
    await docRef.set(payload);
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

export async function listAttemptIntegrityEvents(
  attemptId: string
): Promise<IntegrityEventRecord[]> {
  const db = getAdminDb();
  const snap = await db
    .collection("assessment_integrity_events")
    .where("attempt_id", "==", attemptId)
    .get();
  return snap.docs
    .map((d) => d.data() as IntegrityEventRecord)
    .sort((a, b) =>
      String(a.start_timestamp ?? a.timestamp ?? "").localeCompare(
        String(b.start_timestamp ?? b.timestamp ?? "")
      )
    );
}
