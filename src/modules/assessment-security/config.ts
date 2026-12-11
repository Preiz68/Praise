import { getAdminDb } from "@/lib/firebase/admin";
import {
  ASSESSMENT_SECURITY_DOC_ID,
  normalizeAssessmentSecurityConfig,
  type AssessmentSecurityConfig,
} from "./types";

export {
  ASSESSMENT_SECURITY_DOC_ID,
  DEFAULT_ASSESSMENT_SECURITY_CONFIG,
  normalizeAssessmentSecurityConfig,
  type AssessmentSecurityConfig,
} from "./types";

export async function getAssessmentSecurityConfig(): Promise<AssessmentSecurityConfig> {
  const db = getAdminDb();
  const snap = await db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID).get();
  const data = snap.exists ? (snap.data()?.value as Record<string, unknown> | undefined) : undefined;
  return normalizeAssessmentSecurityConfig(data);
}
