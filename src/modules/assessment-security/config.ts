import { getAdminDb } from "@/lib/firebase/admin";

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
};

export const ASSESSMENT_SECURITY_DOC_ID = "assessment_security";

export function normalizeAssessmentSecurityConfig(
  raw: Record<string, unknown> | undefined | null
): AssessmentSecurityConfig {
  if (!raw) return { ...DEFAULT_ASSESSMENT_SECURITY_CONFIG };

  const hb = Number(raw.heartbeatTimeoutSeconds ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG.heartbeatTimeoutSeconds);
  const grace = Number(raw.exitGracePeriodSeconds ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG.exitGracePeriodSeconds);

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
  };
}

export async function getAssessmentSecurityConfig(): Promise<AssessmentSecurityConfig> {
  const db = getAdminDb();
  const snap = await db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID).get();
  const data = snap.exists ? (snap.data()?.value as Record<string, unknown> | undefined) : undefined;
  return normalizeAssessmentSecurityConfig(data);
}
