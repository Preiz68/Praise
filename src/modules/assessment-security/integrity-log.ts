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
  | "SUSTAINED_HEAD_DEVIATION"
  | "REPEATED_HEAD_TURNS"
  | "SUSTAINED_GAZE_DEVIATION"
  | "REPEATED_GAZE_DEVIATION"
  | "FACE_ABSENCE"
  | "MULTIPLE_FACES_PRESENT"
  | "CAMERA_OBSTRUCTION"
  | "CAMERA_INTERRUPTED"
  | "POOR_LIGHTING"
  | "SUSTAINED_SPEECH_ACTIVITY"
  | "REPEATED_SPEECH_ACTIVITY"
  | "POSSIBLE_MULTIPLE_VOICES"
  | "MICROPHONE_INTERRUPTED"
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
