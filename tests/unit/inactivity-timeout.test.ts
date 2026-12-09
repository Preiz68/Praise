import { describe, it, expect } from "vitest";
import {
  computeInactivityState,
  QUIZ_INACTIVITY_TIMEOUT_MS,
} from "@/hooks/useInactivityTimeout";

describe("computeInactivityState", () => {
  it("uses a 3-minute default timeout", () => {
    expect(QUIZ_INACTIVITY_TIMEOUT_MS).toBe(180_000);
  });

  it("does not warn or time out before the 30s warning window", () => {
    const state = computeInactivityState(120_000);
    expect(state).toEqual({
      secondsRemaining: 60,
      timedOut: false,
      showWarning: false,
    });
  });

  it("shows warning in the final 30 seconds before timeout", () => {
    const state = computeInactivityState(155_000);
    expect(state).toEqual({
      secondsRemaining: 25,
      timedOut: false,
      showWarning: true,
    });
  });

  it("marks timedOut once 3 minutes of inactivity have elapsed", () => {
    const state = computeInactivityState(180_000);
    expect(state).toEqual({
      secondsRemaining: 0,
      timedOut: true,
      showWarning: false,
    });
  });
});
