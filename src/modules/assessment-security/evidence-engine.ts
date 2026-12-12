import type {
  ConfidenceCategory,
  IntegrityEventRecord,
  IntegrityEventSource,
  IntegrityEventType,
} from "./integrity-log";
import type { AssessmentSecurityConfig } from "./types";

export type ConcernLevel =
  | "NORMAL"
  | "LOW"
  | "MODERATE"
  | "HIGH"
  | "VERY_HIGH"
  | "INSUFFICIENT_EVIDENCE";

export type IntegrityReviewStatus =
  | "PENDING_INTEGRITY_REVIEW"
  | "APPROVED"
  | "INVALIDATED"
  | "INCONCLUSIVE";

export interface PatternFinding {
  eventType: IntegrityEventType;
  source: IntegrityEventSource;
  occurrences: number;
  totalDurationMs: number;
  maxConfidence: ConfidenceCategory;
  isRepeated: boolean;
  description: string;
}

export interface EvidenceEvaluationResult {
  concernLevel: ConcernLevel;
  suspicionScore: number;
  independentSources: IntegrityEventSource[];
  corroboratedMultiSource: boolean;
  hasSevereViolation: boolean;
  observedPatterns: PatternFinding[];
  monitoringLimitations: string[];
  unavailablePeriodsCount: number;
  totalReliableSignals: number;
  summaryText: string;
}

export interface ReviewTriggerDecision {
  shouldCreateReview: boolean;
  shouldHoldProgression: boolean;
  shouldNotifyAdmin: boolean;
  inMasteryBand: boolean;
  reachedMasteryThreshold: boolean;
  triggerReason: string | null;
}

export const CONCERN_THRESHOLDS = {
  LOW: 15,
  MODERATE: 30,
  HIGH: 55,
  VERY_HIGH: 80,
} as const;

const NON_SUSPICIOUS_EVENTS = new Set<IntegrityEventType>([
  "ASSESSMENT_STARTED",
  "ASSESSMENT_SUBMITTED",
  "ASSESSMENT_EXPIRED",
  "ASSESSMENT_TERMINATED",
  "CONNECTION_LOST",
  "CONNECTION_RESTORED",
  "MONITORING_CONSENT_RECORDED",
  "MONITORING_UNAVAILABLE",
  "POOR_LIGHTING",
  "HEARTBEAT_EXPIRED",
]);

const BASE_WEIGHTS: Partial<Record<IntegrityEventType, number>> = {
  // Camera
  SUSTAINED_HEAD_DEVIATION: 14,
  REPEATED_HEAD_TURNS: 18,
  SUSTAINED_GAZE_DEVIATION: 8,
  REPEATED_GAZE_DEVIATION: 12,
  FACE_ABSENCE: 18,
  MULTIPLE_FACES_PRESENT: 28,
  CAMERA_OBSTRUCTION: 22,
  CAMERA_INTERRUPTED: 14,
  // Audio
  SUSTAINED_SPEECH_ACTIVITY: 14,
  REPEATED_SPEECH_ACTIVITY: 18,
  POSSIBLE_MULTIPLE_VOICES: 24,
  MICROPHONE_INTERRUPTED: 12,
  // Browser / Policy
  APP_OR_TAB_EXIT: 30,
  FULLSCREEN_EXIT: 22,
  NAVIGATION_ATTEMPT: 16,
  DISPLAY_CAPTURE_DETECTED: 40,
  SESSION_CONFLICT: 28,
};

const CONFIDENCE_MULTIPLIER: Record<ConfidenceCategory, number> = {
  low: 0.45,
  medium: 0.75,
  high: 1.0,
};

const SEVERE_POLICY_EVENTS = new Set<IntegrityEventType>([
  "DISPLAY_CAPTURE_DETECTED",
  "SESSION_CONFLICT",
]);

function confidenceRank(c: ConfidenceCategory): number {
  return c === "high" ? 3 : c === "medium" ? 2 : 1;
}

function describeEventType(type: IntegrityEventType, count: number, durationMs: number): string {
  const secs = Math.round(durationMs / 1000);
  const labelMap: Record<IntegrityEventType, string> = {
    ASSESSMENT_STARTED: "Assessment started",
    APP_OR_TAB_EXIT: "Tab or application switch",
    FULLSCREEN_EXIT: "Fullscreen exited",
    NAVIGATION_ATTEMPT: "Navigation away attempted",
    SESSION_CONFLICT: "Concurrent session conflict",
    HEARTBEAT_EXPIRED: "Heartbeat expired",
    CONNECTION_LOST: "Network connection lost",
    CONNECTION_RESTORED: "Network connection restored",
    DISPLAY_CAPTURE_DETECTED: "Display capture / screen sharing detected",
    ASSESSMENT_SUBMITTED: "Assessment submitted",
    ASSESSMENT_EXPIRED: "Assessment expired",
    ASSESSMENT_TERMINATED: "Assessment terminated",
    SUSTAINED_HEAD_DEVIATION: "Sustained head orientation away from screen",
    REPEATED_HEAD_TURNS: "Repeated head turns away from screen",
    SUSTAINED_GAZE_DEVIATION: "Sustained gaze deviation (supporting signal)",
    REPEATED_GAZE_DEVIATION: "Repeated gaze deviations (supporting signal)",
    FACE_ABSENCE: "Face absent from camera frame",
    MULTIPLE_FACES_PRESENT: "Additional face(s) detected in frame",
    CAMERA_OBSTRUCTION: "Camera lens obstructed or covered",
    CAMERA_INTERRUPTED: "Camera stream interrupted",
    POOR_LIGHTING: "Poor lighting conditions",
    SUSTAINED_SPEECH_ACTIVITY: "Sustained speech-like audio activity",
    REPEATED_SPEECH_ACTIVITY: "Repeated speech activity",
    POSSIBLE_MULTIPLE_VOICES: "Possible multiple voices detected",
    MICROPHONE_INTERRUPTED: "Microphone stream interrupted",
    MONITORING_UNAVAILABLE: "Monitoring unavailable",
    MONITORING_CONSENT_RECORDED: "Monitoring consent recorded",
  };
  const base = labelMap[type] ?? type;
  return secs > 0 ? `${base} (${count}x, ${secs}s total)` : `${base} (${count}x)`;
}

/**
 * Deterministic repeated-pattern & evidence aggregation engine.
 * Combines camera, audio, and browser integrity events without treating
 * isolated movements, gaze-only events, or unavailable sensors as cheating.
 */
export function evaluateIntegrityEvidence(
  events: readonly IntegrityEventRecord[],
  config: Pick<AssessmentSecurityConfig, "eventCooldownMs" | "repeatedEventWindowSeconds">
): EvidenceEvaluationResult {
  const sorted = [...events].sort((a, b) =>
    String(a.start_timestamp ?? a.timestamp).localeCompare(
      String(b.start_timestamp ?? b.timestamp)
    )
  );

  const monitoringLimitations: string[] = [];
  let unavailablePeriodsCount = 0;
  let unavailableHardwareCount = 0;

  // Deduplicate events per (event_type, source) within cooldownMs
  const lastAcceptedMsByKey = new Map<string, number>();
  const dedupedReliable: IntegrityEventRecord[] = [];

  for (const ev of sorted) {
    if (
      ev.event_type === "MONITORING_UNAVAILABLE" ||
      ev.event_type === "POOR_LIGHTING" ||
      ev.reliability === "unavailable"
    ) {
      unavailablePeriodsCount++;
      if (ev.event_type === "MONITORING_UNAVAILABLE") {
        unavailableHardwareCount++;
      }
      monitoringLimitations.push(
        ev.conditions ||
          `${ev.source} monitoring was ${ev.reliability === "unavailable" ? "unavailable" : "degraded"} at ${ev.timestamp}`
      );
      continue;
    }

    if (NON_SUSPICIOUS_EVENTS.has(ev.event_type)) {
      continue;
    }

    const key = `${ev.source}:${ev.event_type}`;
    const tsMs = Date.parse(ev.start_timestamp ?? ev.timestamp) || 0;
    const prevMs = lastAcceptedMsByKey.get(key);
    if (prevMs !== undefined && tsMs - prevMs < config.eventCooldownMs) {
      continue;
    }
    lastAcceptedMsByKey.set(key, tsMs);
    dedupedReliable.push(ev);
  }

  if (dedupedReliable.length === 0) {
    return {
      concernLevel: unavailableHardwareCount >= 2 ? "INSUFFICIENT_EVIDENCE" : "NORMAL",
      suspicionScore: 0,
      independentSources: [],
      corroboratedMultiSource: false,
      hasSevereViolation: false,
      observedPatterns: [],
      monitoringLimitations: Array.from(new Set(monitoringLimitations)),
      unavailablePeriodsCount,
      totalReliableSignals: 0,
      summaryText:
        unavailablePeriodsCount > 0
          ? `No suspicious patterns observed. ${unavailablePeriodsCount} monitoring limitation period(s) recorded.`
          : "No suspicious patterns observed.",
    };
  }

  // Group by event_type for pattern analysis
  const byType = new Map<IntegrityEventType, IntegrityEventRecord[]>();
  const sourceScores = new Map<IntegrityEventSource, number>();

  for (const ev of dedupedReliable) {
    const list = byType.get(ev.event_type) ?? [];
    list.push(ev);
    byType.set(ev.event_type, list);
  }

  const observedPatterns: PatternFinding[] = [];
  let hasSevereViolation = false;
  let onlyGazeSignals = true;

  for (const [eventType, list] of byType.entries()) {
    const source = list[0]!.source;
    if (
      eventType !== "SUSTAINED_GAZE_DEVIATION" &&
      eventType !== "REPEATED_GAZE_DEVIATION"
    ) {
      onlyGazeSignals = false;
    }
    if (SEVERE_POLICY_EVENTS.has(eventType)) {
      hasSevereViolation = true;
    }

    const occurrences = list.reduce((sum, e) => sum + Math.max(1, e.frequency || 1), 0);
    const totalDurationMs = list.reduce((sum, e) => sum + Math.max(0, e.duration_ms || 0), 0);
    const maxConfidence = list.reduce<ConfidenceCategory>(
      (best, e) => (confidenceRank(e.confidence) > confidenceRank(best) ? e.confidence : best),
      "low"
    );

    const firstMs = Date.parse(list[0]!.start_timestamp ?? list[0]!.timestamp) || 0;
    const lastMs =
      Date.parse(list[list.length - 1]!.end_timestamp ?? list[list.length - 1]!.timestamp) || 0;
    const withinWindow =
      list.length >= 2 && (lastMs - firstMs) / 1000 <= config.repeatedEventWindowSeconds;
    const isRepeated = occurrences >= 2 || withinWindow || list.some((e) => e.is_repeated);

    const baseWeight = BASE_WEIGHTS[eventType] ?? 10;
    // Diminishing returns per repeated occurrence within the same sensor/type
    let typeScore = 0;
    list.forEach((ev, idx) => {
      const decay = idx === 0 ? 1 : idx === 1 ? 0.7 : 0.45;
      const confMult = CONFIDENCE_MULTIPLIER[ev.confidence] ?? 0.75;
      const relMult = ev.reliability === "degraded" ? 0.5 : 1.0;
      const durationBonus = ev.duration_ms >= 8000 ? 1.25 : 1.0;
      typeScore += baseWeight * decay * confMult * relMult * durationBonus;
    });

    // Cap single-source unreliable/low-confidence inflation
    const hasOnlyLowConfidence = list.every(
      (e) => e.confidence === "low" || e.reliability === "degraded"
    );
    if (hasOnlyLowConfidence) {
      typeScore = Math.min(typeScore, 24);
    }

    sourceScores.set(source, (sourceScores.get(source) ?? 0) + typeScore);

    observedPatterns.push({
      eventType,
      source,
      occurrences,
      totalDurationMs,
      maxConfidence,
      isRepeated,
      description: describeEventType(eventType, occurrences, totalDurationMs),
    });
  }

  // Cap any single source to prevent one noisy sensor from creating a VERY_HIGH verdict alone,
  // unless it's a severe policy violation or multiple distinct high-confidence events.
  let rawTotal = 0;
  for (const [, score] of sourceScores.entries()) {
    rawTotal += Math.min(score, hasSevereViolation ? 90 : 62);
  }

  // Check temporal correlation across >= 2 independent sources (within 60s)
  const independentSources = Array.from(sourceScores.keys());
  let corroboratedMultiSource = false;
  if (independentSources.length >= 2) {
    for (let i = 0; i < dedupedReliable.length && !corroboratedMultiSource; i++) {
      const a = dedupedReliable[i]!;
      const aMs = Date.parse(a.start_timestamp ?? a.timestamp) || 0;
      for (let j = i + 1; j < dedupedReliable.length; j++) {
        const b = dedupedReliable[j]!;
        if (b.source === a.source) continue;
        const bMs = Date.parse(b.start_timestamp ?? b.timestamp) || 0;
        if (Math.abs(bMs - aMs) <= 60_000) {
          corroboratedMultiSource = true;
          break;
        }
      }
    }
  }

  if (corroboratedMultiSource) {
    rawTotal += 18;
  }

  // Gaze-only rule: never classify HIGH/VERY_HIGH solely on gaze estimation
  if (onlyGazeSignals) {
    rawTotal = Math.min(rawTotal, CONCERN_THRESHOLDS.MODERATE);
  }

  const suspicionScore = Math.min(100, Math.round(rawTotal));

  let concernLevel: ConcernLevel = "NORMAL";
  if (suspicionScore >= CONCERN_THRESHOLDS.VERY_HIGH) {
    concernLevel = "VERY_HIGH";
  } else if (suspicionScore >= CONCERN_THRESHOLDS.HIGH) {
    concernLevel = "HIGH";
  } else if (suspicionScore >= CONCERN_THRESHOLDS.MODERATE) {
    concernLevel = "MODERATE";
  } else if (suspicionScore >= CONCERN_THRESHOLDS.LOW) {
    concernLevel = "LOW";
  } else if (unavailableHardwareCount >= 2 && dedupedReliable.length === 0) {
    concernLevel = "INSUFFICIENT_EVIDENCE";
  }

  const uniqueLimitations = Array.from(new Set(monitoringLimitations));
  const patternSummary = observedPatterns.map((p) => p.description).join("; ");
  const summaryText = `${concernLevel} concern (${independentSources.length} independent signal source(s)): ${patternSummary}.${
    uniqueLimitations.length > 0
      ? ` Limitations: ${uniqueLimitations.length} degraded/unavailable period(s).`
      : ""
  }`;

  return {
    concernLevel,
    suspicionScore,
    independentSources,
    corroboratedMultiSource,
    hasSevereViolation,
    observedPatterns,
    monitoringLimitations: uniqueLimitations,
    unavailablePeriodsCount,
    totalReliableSignals: dedupedReliable.length,
    summaryText,
  };
}

/**
 * Score-based Administrator Review Trigger (Section 6).
 * Evaluates whether a completed attempt should be held for admin review
 * based on integrity concern level + proximity to the 90% mastery threshold.
 */
export function evaluateReviewTrigger(params: {
  evaluation: EvidenceEvaluationResult;
  scorePercentage: number;
  masteryThreshold: number;
  config: Pick<
    AssessmentSecurityConfig,
    "masteryReviewMarginPercent" | "highConcernAlwaysReview" | "holdProgressionPendingReview"
  >;
}): ReviewTriggerDecision {
  const { evaluation, scorePercentage, masteryThreshold, config } = params;
  const reachedMasteryThreshold = scorePercentage >= masteryThreshold;
  const minBand = masteryThreshold - config.masteryReviewMarginPercent;
  const maxBand = masteryThreshold + config.masteryReviewMarginPercent;
  const inMasteryBand = scorePercentage >= minBand && scorePercentage <= maxBand;

  const isHighOrVeryHigh =
    evaluation.concernLevel === "HIGH" || evaluation.concernLevel === "VERY_HIGH";

  if (!isHighOrVeryHigh && !evaluation.hasSevereViolation) {
    return {
      shouldCreateReview: false,
      shouldHoldProgression: false,
      shouldNotifyAdmin: false,
      inMasteryBand,
      reachedMasteryThreshold,
      triggerReason: null,
    };
  }

  // Trigger 1: HIGH or VERY_HIGH concern in the mastery review band, OR VERY_HIGH concern that achieved mastery (>= 90%)
  if (
    isHighOrVeryHigh &&
    (inMasteryBand || (evaluation.concernLevel === "VERY_HIGH" && reachedMasteryThreshold))
  ) {
    return {
      shouldCreateReview: true,
      shouldHoldProgression: config.holdProgressionPendingReview,
      shouldNotifyAdmin: true,
      inMasteryBand,
      reachedMasteryThreshold,
      triggerReason: `${evaluation.concernLevel} integrity concern on an attempt scoring ${scorePercentage}% (${
        inMasteryBand
          ? `within ${minBand}%–${maxBand}% mastery review band`
          : `meets ${masteryThreshold}% mastery threshold`
      }).`,
    };
  }

  // Trigger 2: Severe policy violation or admin configured all HIGH/VERY_HIGH cases for review
  if (evaluation.hasSevereViolation || config.highConcernAlwaysReview) {
    return {
      shouldCreateReview: true,
      shouldHoldProgression: config.holdProgressionPendingReview && reachedMasteryThreshold,
      shouldNotifyAdmin: true,
      inMasteryBand,
      reachedMasteryThreshold,
      triggerReason: evaluation.hasSevereViolation
        ? `Severe integrity policy event detected (${evaluation.concernLevel} concern, score ${scorePercentage}%).`
        : `${evaluation.concernLevel} integrity concern flagged under always-review policy (score ${scorePercentage}%).`,
    };
  }

  // Outside mastery band (e.g. 60% with high concern): retain integrity record without triggering mastery-band review hold
  return {
    shouldCreateReview: false,
    shouldHoldProgression: false,
    shouldNotifyAdmin: false,
    inMasteryBand,
    reachedMasteryThreshold,
    triggerReason: null,
  };
}
