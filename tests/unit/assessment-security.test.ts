import { describe, it, expect } from "vitest";
import {
  assertValidLifecycleTransition,
  canTransitionLifecycleState,
  isTerminalLifecycleState,
} from "@/modules/assessment-security/state-machine";
import {
  DEFAULT_ASSESSMENT_SECURITY_CONFIG,
  normalizeAssessmentSecurityConfig,
} from "@/modules/assessment-security/config";

describe("Assessment Lifecycle State Machine", () => {
  it("allows valid forward transitions", () => {
    expect(canTransitionLifecycleState("NOT_STARTED", "ACTIVE")).toBe(true);
    expect(canTransitionLifecycleState("ACTIVE", "SUBMITTED")).toBe(true);
    expect(canTransitionLifecycleState("ACTIVE", "EXPIRED")).toBe(true);
    expect(canTransitionLifecycleState("ACTIVE", "TERMINATED")).toBe(true);
    expect(canTransitionLifecycleState("ACTIVE", "ABANDONED")).toBe(true);
  });

  it("forbids reopening any terminal state", () => {
    for (const terminal of ["SUBMITTED", "EXPIRED", "TERMINATED", "ABANDONED"] as const) {
      expect(isTerminalLifecycleState(terminal)).toBe(true);
      expect(canTransitionLifecycleState(terminal, "ACTIVE")).toBe(false);
      expect(() => assertValidLifecycleTransition(terminal, "ACTIVE")).toThrow();
    }
  });
});

describe("Assessment Security Config", () => {
  it("uses strict exit termination and single-session lock by default", () => {
    const cfg = normalizeAssessmentSecurityConfig(undefined);
    expect(cfg).toEqual(DEFAULT_ASSESSMENT_SECURITY_CONFIG);
    expect(cfg.strictExitTermination).toBe(true);
    expect(cfg.enforceSingleSessionLock).toBe(true);
    expect(cfg.applyToPracticeMode).toBe(false);
  });

  it("clamps heartbeatTimeoutSeconds and exitGracePeriodSeconds within safe bounds", () => {
    const cfg = normalizeAssessmentSecurityConfig({
      heartbeatTimeoutSeconds: 5,
      exitGracePeriodSeconds: 120,
    });
    expect(cfg.heartbeatTimeoutSeconds).toBe(30);
    expect(cfg.exitGracePeriodSeconds).toBe(30);
  });
});
