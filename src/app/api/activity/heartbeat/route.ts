import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute } from "@/lib/http/handler";
import { heartbeatSchema } from "@/lib/validation/schemas";
import {
  ASSESSMENT_SECURITY_DOC_ID,
  normalizeAssessmentSecurityConfig,
} from "@/modules/assessment-security/config";
import { recordIntegrityEvent } from "@/modules/assessment-security/integrity-log";
import { resolveLifecycleStateFromAttemptDoc } from "@/modules/assessment-security/state-machine";

export const POST = createProtectedRoute(
  {
    auth: "user",
    routeName: "POST /api/activity/heartbeat",
    rateLimit: { keyPrefix: "heartbeat", maxRequests: 20, windowMs: 60_000 },
    bodySchema: heartbeatSchema,
    allowEmptyJson: true,
  },
  async ({ auth, body }) => {
    const db = getAdminDb();
    const studentId = auth.userId;
    const { subjectId, topicId, attemptId, practiceAttemptId, sessionId } = body;

    return db.runTransaction(async (tx) => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const today = nowIso.slice(0, 10);

      const [capSnap, securitySnap] = await Promise.all([
        tx.get(db.collection("platform_settings").doc("max_heartbeat_cap_seconds")),
        tx.get(db.collection("platform_settings").doc(ASSESSMENT_SECURITY_DOC_ID)),
      ]);
      const cap = Number(capSnap.data()?.value ?? 45);
      const securityConfig = normalizeAssessmentSecurityConfig(
        securitySnap.exists
          ? (securitySnap.data()?.value as Record<string, unknown> | undefined)
          : undefined
      );
      const heartbeatTimeoutMs = securityConfig.heartbeatTimeoutSeconds * 1000;

      const profileRef = db.collection("profiles").doc(studentId);
      const scopeKey = `${subjectId ?? "none"}_${topicId ?? "none"}`;
      const sessionRef =
        db
          .collection("activity_sessions")
          .doc(`${studentId}__${today}__${scopeKey}`);

      const attemptRef = attemptId ? db.collection("assessment_attempts").doc(attemptId) : null;
      const practiceRef = practiceAttemptId
        ? db.collection("practice_attempts").doc(practiceAttemptId)
        : null;

      const [sessionSnap, attemptSnap, practiceSnap] = await Promise.all([
        tx.get(sessionRef),
        attemptRef ? tx.get(attemptRef) : Promise.resolve(null),
        practiceRef ? tx.get(practiceRef) : Promise.resolve(null),
      ]);

      let delta = 0;

      if (attemptSnap && attemptSnap.exists && attemptSnap.data()?.student_id === studentId) {
        const aData = attemptSnap.data()!;
        const lifecycle = resolveLifecycleStateFromAttemptDoc(aData);

        if (lifecycle !== "ACTIVE" || aData.status !== "in_progress") {
          return {
            ok: true,
            terminated: lifecycle === "TERMINATED" || lifecycle === "ABANDONED",
            lifecycleState: lifecycle,
            reason: (aData.termination_reason as string | null) ?? null,
          };
        }

        if (sessionId && aData.active_session_id && sessionId !== aData.active_session_id) {
          return {
            ok: true,
            terminated: true,
            lifecycleState: "TERMINATED",
            reason: "SESSION_CONFLICT",
          };
        }

        const lastIso = aData.last_heartbeat_at as string | undefined;
        const lastMs = lastIso ? Date.parse(lastIso) : nowMs;
        const elapsedSinceLastMs = Math.max(0, nowMs - lastMs);

        if (elapsedSinceLastMs > heartbeatTimeoutMs) {
          const aTopicId = String(aData.topic_id ?? topicId ?? "");
          tx.update(attemptRef!, {
            status: "abandoned",
            lifecycle_state: "ABANDONED",
            termination_reason: "HEARTBEAT_EXPIRED",
            terminated_at: nowIso,
          });
          if (aTopicId) {
            tx.set(
              db.collection("student_topic_locks").doc(`${studentId}__${aTopicId}`),
              { active_attempt_id: null, updated_at: nowIso },
              { merge: true }
            );
          }
          tx.set(
            db.collection("student_active_assessment_locks").doc(studentId),
            { active_attempt_id: null, active_session_id: null, updated_at: nowIso },
            { merge: true }
          );
          await recordIntegrityEvent({
            studentId,
            assessmentId: aTopicId || "unknown",
            attemptId: attemptSnap.id,
            sessionId: (aData.active_session_id as string | null) ?? null,
            eventType: "HEARTBEAT_EXPIRED",
            metadata: { elapsedSeconds: Math.round(elapsedSinceLastMs / 1000) },
            tx,
          });
          return {
            ok: true,
            terminated: true,
            lifecycleState: "ABANDONED",
            reason: "HEARTBEAT_EXPIRED",
          };
        }

        delta = Math.min(Math.floor(elapsedSinceLastMs / 1000), cap);
        tx.update(attemptRef!, {
          active_duration_seconds: Number(aData.active_duration_seconds ?? 0) + delta,
          last_heartbeat_at: nowIso,
        });
      } else if (
        practiceSnap &&
        practiceSnap.exists &&
        practiceSnap.data()?.student_id === studentId &&
        practiceSnap.data()?.status === "in_progress"
      ) {
        const lastIso = practiceSnap.data()?.last_heartbeat_at as string | undefined;
        const lastMs = lastIso ? Date.parse(lastIso) : nowMs;
        delta = Math.min(Math.max(Math.floor((nowMs - lastMs) / 1000), 0), cap);
        tx.update(practiceRef!, {
          active_duration_seconds:
            Number(practiceSnap.data()?.active_duration_seconds ?? 0) + delta,
          last_heartbeat_at: nowIso,
        });
      }

      tx.update(profileRef, { last_active_at: nowIso, updated_at: nowIso });

      if (sessionSnap.exists) {
        if (delta === 0) {
          const lastIso = sessionSnap.data()?.last_heartbeat_at as string | undefined;
          const lastMs = lastIso ? Date.parse(lastIso) : nowMs;
          delta = Math.min(Math.max(Math.floor((nowMs - lastMs) / 1000), 0), cap);
        }
        tx.update(sessionRef, {
          active_seconds: Number(sessionSnap.data()?.active_seconds ?? 0) + delta,
          last_heartbeat_at: nowIso,
        });
      } else {
        tx.set(sessionRef, {
          student_id: studentId,
          subject_id: subjectId ?? null,
          topic_id: topicId ?? null,
          attempt_id: attemptId ?? null,
          practice_attempt_id: practiceAttemptId ?? null,
          activity_date: today,
          active_seconds: Math.max(delta, 0),
          last_heartbeat_at: nowIso,
          created_at: nowIso,
        });
      }

      return { recorded_seconds: delta, server_time: nowIso };
    });
  }
);
