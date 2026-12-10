import { Errors } from "@/lib/http/errors";

export type AssessmentLifecycleState =
  | "NOT_STARTED"
  | "ACTIVE"
  | "SUBMITTED"
  | "EXPIRED"
  | "TERMINATED"
  | "ABANDONED";

export type TerminationReason =
  | "APP_OR_TAB_EXIT"
  | "FULLSCREEN_EXIT"
  | "USER_EXIT"
  | "NAVIGATION_EXIT"
  | "HEARTBEAT_EXPIRED"
  | "SESSION_CONFLICT";

const VALID_TRANSITIONS: Record<AssessmentLifecycleState, readonly AssessmentLifecycleState[]> = {
  NOT_STARTED: ["ACTIVE"],
  ACTIVE: ["SUBMITTED", "EXPIRED", "TERMINATED", "ABANDONED"],
  SUBMITTED: [],
  EXPIRED: [],
  TERMINATED: [],
  ABANDONED: [],
};

export function isTerminalLifecycleState(state: AssessmentLifecycleState): boolean {
  return VALID_TRANSITIONS[state].length === 0;
}

export function canTransitionLifecycleState(
  from: AssessmentLifecycleState,
  to: AssessmentLifecycleState
): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export function assertValidLifecycleTransition(
  from: AssessmentLifecycleState,
  to: AssessmentLifecycleState
): void {
  if (!canTransitionLifecycleState(from, to)) {
    throw Errors.conflict(
      `Invalid assessment state transition from ${from} to ${to}.`,
      "INVALID_ASSESSMENT_STATE_TRANSITION"
    );
  }
}

export function resolveLifecycleStateFromAttemptDoc(
  data: Record<string, unknown> | undefined
): AssessmentLifecycleState {
  if (!data) return "NOT_STARTED";
  const explicit = data.lifecycle_state as AssessmentLifecycleState | undefined;
  if (
    explicit === "NOT_STARTED" ||
    explicit === "ACTIVE" ||
    explicit === "SUBMITTED" ||
    explicit === "EXPIRED" ||
    explicit === "TERMINATED" ||
    explicit === "ABANDONED"
  ) {
    return explicit;
  }
  const status = String(data.status ?? "");
  if (status === "in_progress") return "ACTIVE";
  if (status === "completed") return "SUBMITTED";
  if (status === "terminated") return "TERMINATED";
  if (status === "expired") return "EXPIRED";
  if (status === "abandoned") return "ABANDONED";
  return "NOT_STARTED";
}
