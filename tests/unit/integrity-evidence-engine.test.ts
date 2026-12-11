import { describe, expect, it } from "vitest";
import {
  evaluateIntegrityEvidence,
  evaluateReviewTrigger,
} from "@/modules/assessment-security/evidence-engine";
import type { IntegrityEventRecord } from "@/modules/assessment-security/integrity-log";
import { DEFAULT_ASSESSMENT_SECURITY_CONFIG } from "@/modules/assessment-security/types";

function makeEvent(
  overrides: Partial<IntegrityEventRecord> & Pick<IntegrityEventRecord, "event_type" | "source">
): IntegrityEventRecord {
  const ts = overrides.timestamp ?? "2026-12-11T10:00:00.000Z";
  return {
    id: overrides.id ?? `ev-${Math.random().toString(36).slice(2, 8)}`,
    student_id: "stu-1",
    assessment_id: "top-1",
    attempt_id: "att-1",
    session_id: "sess-1",
    timestamp: ts,
    start_timestamp: overrides.start_timestamp ?? ts,
    end_timestamp: overrides.end_timestamp ?? ts,
    duration_ms: overrides.duration_ms ?? 4500,
    frequency: overrides.frequency ?? 1,
    confidence: overrides.confidence ?? "medium",
    reliability: overrides.reliability ?? "reliable",
    is_repeated: overrides.is_repeated ?? false,
    corroborated: overrides.corroborated ?? false,
    conditions: overrides.conditions ?? null,
    dedupe_key: overrides.dedupe_key ?? null,
    metadata: overrides.metadata ?? {},
    ...overrides,
  };
}

describe("Evidence Aggregation & Score-Based Review Trigger", () => {
  it("treats an isolated single head deviation as LOW/NORMAL concern, not cheating", () => {
    const res = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "SUSTAINED_HEAD_DEVIATION",
          source: "camera",
          confidence: "medium",
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    expect(["NORMAL", "LOW"]).toContain(res.concernLevel);
    expect(res.corroboratedMultiSource).toBe(false);
  });

  it("caps three events from the same unreliable/low-confidence signal without inflating corroboration", () => {
    const res = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "POSSIBLE_MULTIPLE_VOICES",
          source: "audio",
          confidence: "low",
          reliability: "degraded",
          timestamp: "2026-12-11T10:00:00.000Z",
        }),
        makeEvent({
          event_type: "POSSIBLE_MULTIPLE_VOICES",
          source: "audio",
          confidence: "low",
          reliability: "degraded",
          timestamp: "2026-12-11T10:01:00.000Z",
        }),
        makeEvent({
          event_type: "POSSIBLE_MULTIPLE_VOICES",
          source: "audio",
          confidence: "low",
          reliability: "degraded",
          timestamp: "2026-12-11T10:02:00.000Z",
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    expect(res.corroboratedMultiSource).toBe(false);
    expect(["NORMAL", "LOW"]).toContain(res.concernLevel);
  });

  it("never classifies HIGH or VERY_HIGH solely from gaze estimation", () => {
    const res = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "REPEATED_GAZE_DEVIATION",
          source: "camera",
          confidence: "medium",
          timestamp: "2026-12-11T10:00:00.000Z",
        }),
        makeEvent({
          event_type: "REPEATED_GAZE_DEVIATION",
          source: "camera",
          confidence: "medium",
          timestamp: "2026-12-11T10:01:00.000Z",
        }),
        makeEvent({
          event_type: "REPEATED_GAZE_DEVIATION",
          source: "camera",
          confidence: "medium",
          timestamp: "2026-12-11T10:02:00.000Z",
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    expect(["NORMAL", "LOW", "MODERATE"]).toContain(res.concernLevel);
  });

  it("treats monitoring unavailable / poor lighting as limitations rather than misconduct", () => {
    const res = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "POOR_LIGHTING",
          source: "camera",
          reliability: "unavailable",
          conditions: "Low room brightness",
        }),
        makeEvent({
          event_type: "MONITORING_UNAVAILABLE",
          source: "system",
          reliability: "unavailable",
          conditions: "MediaPipe unavailable",
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    expect(res.concernLevel).toBe("NORMAL");
    expect(res.suspicionScore).toBe(0);
    expect(res.unavailablePeriodsCount).toBe(2);
    expect(res.monitoringLimitations).toHaveLength(2);
  });

  it("deduplicates repeated events inside the cooldown window", () => {
    const res = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "FACE_ABSENCE",
          source: "camera",
          confidence: "high",
          timestamp: "2026-12-11T10:00:00.000Z",
        }),
        makeEvent({
          event_type: "FACE_ABSENCE",
          source: "camera",
          confidence: "high",
          timestamp: "2026-12-11T10:00:02.000Z", // 2s later < 8s cooldown
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    expect(res.totalReliableSignals).toBe(1);
  });

  it("elevates to HIGH/VERY_HIGH when independent camera and audio signals corroborate", () => {
    const res = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "MULTIPLE_FACES_PRESENT",
          source: "camera",
          confidence: "high",
          duration_ms: 9000,
          timestamp: "2026-12-11T10:00:00.000Z",
        }),
        makeEvent({
          event_type: "REPEATED_HEAD_TURNS",
          source: "camera",
          confidence: "high",
          duration_ms: 8500,
          timestamp: "2026-12-11T10:00:20.000Z",
        }),
        makeEvent({
          event_type: "REPEATED_SPEECH_ACTIVITY",
          source: "audio",
          confidence: "high",
          duration_ms: 9000,
          timestamp: "2026-12-11T10:00:25.000Z",
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    expect(res.corroboratedMultiSource).toBe(true);
    expect(["HIGH", "VERY_HIGH"]).toContain(res.concernLevel);
  });

  it("applies the score-based review trigger accurately around the 90% mastery threshold", () => {
    const veryHighEval = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "MULTIPLE_FACES_PRESENT",
          source: "camera",
          confidence: "high",
          duration_ms: 10000,
          timestamp: "2026-12-11T10:00:00.000Z",
        }),
        makeEvent({
          event_type: "REPEATED_HEAD_TURNS",
          source: "camera",
          confidence: "high",
          duration_ms: 9000,
          timestamp: "2026-12-11T10:00:15.000Z",
        }),
        makeEvent({
          event_type: "REPEATED_SPEECH_ACTIVITY",
          source: "audio",
          confidence: "high",
          duration_ms: 9000,
          timestamp: "2026-12-11T10:00:20.000Z",
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    expect(veryHighEval.concernLevel).toBe("VERY_HIGH");

    // 89%, 90%, 94% with VERY_HIGH -> trigger review & hold progression
    for (const score of [89, 90, 94]) {
      const decision = evaluateReviewTrigger({
        evaluation: veryHighEval,
        scorePercentage: score,
        masteryThreshold: 90,
        config: DEFAULT_ASSESSMENT_SECURITY_CONFIG,
      });
      expect(decision.shouldCreateReview).toBe(true);
      expect(decision.shouldHoldProgression).toBe(true);
      expect(decision.shouldNotifyAdmin).toBe(true);
    }

    // 60% with VERY_HIGH (no severe policy event, alwaysReview off) -> no mastery-band trigger
    const lowScoreDecision = evaluateReviewTrigger({
      evaluation: veryHighEval,
      scorePercentage: 60,
      masteryThreshold: 90,
      config: DEFAULT_ASSESSMENT_SECURITY_CONFIG,
    });
    expect(lowScoreDecision.shouldCreateReview).toBe(false);

    // 90% with LOW concern -> no review
    const lowConcernEval = evaluateIntegrityEvidence(
      [
        makeEvent({
          event_type: "SUSTAINED_HEAD_DEVIATION",
          source: "camera",
          confidence: "medium",
        }),
      ],
      DEFAULT_ASSESSMENT_SECURITY_CONFIG
    );
    const lowConcernDecision = evaluateReviewTrigger({
      evaluation: lowConcernEval,
      scorePercentage: 90,
      masteryThreshold: 90,
      config: DEFAULT_ASSESSMENT_SECURITY_CONFIG,
    });
    expect(lowConcernDecision.shouldCreateReview).toBe(false);
  });
});
