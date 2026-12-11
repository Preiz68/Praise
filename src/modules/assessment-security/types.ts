export interface AssessmentSecurityConfig {
  strictExitTermination: boolean;
  requireFullscreen: boolean;
  terminateOnFullscreenExit: boolean;
  enforceSingleSessionLock: boolean;
  shuffleQuestionsOnAllAttempts: boolean;
  shuffleOptionsOnAllAttempts: boolean;
  showWatermark: boolean;
  heartbeatTimeoutSeconds: number;
  exitGracePeriodSeconds: number;
  allowRetakeAfterTermination: boolean;
  applyToPracticeMode: boolean;
  // Intelligent Integrity Monitoring settings
  cameraMonitoringEnabled: boolean;
  audioMonitoringEnabled: boolean;
  requireCameraPermission: boolean;
  requireMicrophonePermission: boolean;
  headDeviationDurationMs: number;
  faceAbsenceGraceMs: number;
  gazeDeviationDurationMs: number;
  speechActivityDurationMs: number;
  repeatedEventWindowSeconds: number;
  eventCooldownMs: number;
  masteryReviewMarginPercent: number;
  highConcernAlwaysReview: boolean;
  holdProgressionPendingReview: boolean;
  evidenceRetentionDays: number;
}

export const DEFAULT_ASSESSMENT_SECURITY_CONFIG: AssessmentSecurityConfig = {
  strictExitTermination: true,
  requireFullscreen: false,
  terminateOnFullscreenExit: true,
  enforceSingleSessionLock: true,
  shuffleQuestionsOnAllAttempts: false,
  shuffleOptionsOnAllAttempts: true,
  showWatermark: true,
  heartbeatTimeoutSeconds: 120,
  exitGracePeriodSeconds: 0,
  allowRetakeAfterTermination: true,
  applyToPracticeMode: false,
  cameraMonitoringEnabled: true,
  audioMonitoringEnabled: true,
  requireCameraPermission: false,
  requireMicrophonePermission: false,
  headDeviationDurationMs: 4000,
  faceAbsenceGraceMs: 6000,
  gazeDeviationDurationMs: 4500,
  speechActivityDurationMs: 3500,
  repeatedEventWindowSeconds: 300,
  eventCooldownMs: 8000,
  masteryReviewMarginPercent: 5,
  highConcernAlwaysReview: false,
  holdProgressionPendingReview: true,
  evidenceRetentionDays: 90,
};

export const ASSESSMENT_SECURITY_DOC_ID = "assessment_security";

export function normalizeAssessmentSecurityConfig(
  raw: Record<string, unknown> | undefined | null
): AssessmentSecurityConfig {
  if (!raw) return { ...DEFAULT_ASSESSMENT_SECURITY_CONFIG };

  const hb = Number(
    raw.heartbeatTimeoutSeconds ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG.heartbeatTimeoutSeconds
  );
  const grace = Number(
    raw.exitGracePeriodSeconds ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG.exitGracePeriodSeconds
  );

  return {
    strictExitTermination:
      typeof raw.strictExitTermination === "boolean"
        ? raw.strictExitTermination
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.strictExitTermination,
    requireFullscreen:
      typeof raw.requireFullscreen === "boolean"
        ? raw.requireFullscreen
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.requireFullscreen,
    terminateOnFullscreenExit:
      typeof raw.terminateOnFullscreenExit === "boolean"
        ? raw.terminateOnFullscreenExit
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.terminateOnFullscreenExit,
    enforceSingleSessionLock:
      typeof raw.enforceSingleSessionLock === "boolean"
        ? raw.enforceSingleSessionLock
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.enforceSingleSessionLock,
    shuffleQuestionsOnAllAttempts:
      typeof raw.shuffleQuestionsOnAllAttempts === "boolean"
        ? raw.shuffleQuestionsOnAllAttempts
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.shuffleQuestionsOnAllAttempts,
    shuffleOptionsOnAllAttempts:
      typeof raw.shuffleOptionsOnAllAttempts === "boolean"
        ? raw.shuffleOptionsOnAllAttempts
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.shuffleOptionsOnAllAttempts,
    showWatermark:
      typeof raw.showWatermark === "boolean"
        ? raw.showWatermark
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.showWatermark,
    heartbeatTimeoutSeconds: Number.isFinite(hb) ? Math.min(600, Math.max(30, Math.round(hb))) : 120,
    exitGracePeriodSeconds: Number.isFinite(grace) ? Math.min(30, Math.max(0, Math.round(grace))) : 0,
    allowRetakeAfterTermination:
      typeof raw.allowRetakeAfterTermination === "boolean"
        ? raw.allowRetakeAfterTermination
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.allowRetakeAfterTermination,
    applyToPracticeMode:
      typeof raw.applyToPracticeMode === "boolean"
        ? raw.applyToPracticeMode
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.applyToPracticeMode,
    cameraMonitoringEnabled:
      typeof raw.cameraMonitoringEnabled === "boolean"
        ? raw.cameraMonitoringEnabled
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.cameraMonitoringEnabled,
    audioMonitoringEnabled:
      typeof raw.audioMonitoringEnabled === "boolean"
        ? raw.audioMonitoringEnabled
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.audioMonitoringEnabled,
    requireCameraPermission:
      typeof raw.requireCameraPermission === "boolean"
        ? raw.requireCameraPermission
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.requireCameraPermission,
    requireMicrophonePermission:
      typeof raw.requireMicrophonePermission === "boolean"
        ? raw.requireMicrophonePermission
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.requireMicrophonePermission,
    headDeviationDurationMs: clampInt(raw.headDeviationDurationMs, 1500, 30000, 4000),
    faceAbsenceGraceMs: clampInt(raw.faceAbsenceGraceMs, 2000, 60000, 6000),
    gazeDeviationDurationMs: clampInt(raw.gazeDeviationDurationMs, 1500, 30000, 4500),
    speechActivityDurationMs: clampInt(raw.speechActivityDurationMs, 1000, 30000, 3500),
    repeatedEventWindowSeconds: clampInt(raw.repeatedEventWindowSeconds, 60, 1800, 300),
    eventCooldownMs: clampInt(raw.eventCooldownMs, 2000, 60000, 8000),
    masteryReviewMarginPercent: clampInt(raw.masteryReviewMarginPercent, 0, 25, 5),
    highConcernAlwaysReview:
      typeof raw.highConcernAlwaysReview === "boolean"
        ? raw.highConcernAlwaysReview
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.highConcernAlwaysReview,
    holdProgressionPendingReview:
      typeof raw.holdProgressionPendingReview === "boolean"
        ? raw.holdProgressionPendingReview
        : DEFAULT_ASSESSMENT_SECURITY_CONFIG.holdProgressionPendingReview,
    evidenceRetentionDays: clampInt(raw.evidenceRetentionDays, 7, 365, 90),
  };
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw ?? fallback);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}
