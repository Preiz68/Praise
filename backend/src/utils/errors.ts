export type DomainErrorCode =
  | "UNAUTHORIZED"
  | "ACCOUNT_INACTIVE"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "TOPIC_LOCKED"
  | "TOPIC_NOT_FOUND"
  | "SUBJECT_NOT_FOUND"
  | "ATTEMPT_NOT_FOUND"
  | "ATTEMPT_NOT_IN_PROGRESS"
  | "QUESTION_NOT_IN_ATTEMPT"
  | "NO_ACTIVE_QUESTION_SET"
  | "NO_PUBLISHED_QUESTIONS"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "SESSION_CONFLICT"
  | "ACTIVE_ASSESSMENT_SESSION_EXISTS"
  | "RETAKE_LOCKED_AFTER_TERMINATION"
  | "INVALID_ASSESSMENT_STATE_TRANSITION"
  | "MAX_ANSWER_CHANGES_REACHED"
  | "UNPROCESSABLE_ENTITY"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "DEPARTMENT_NOT_FOUND"
  | "ONBOARDING_REQUIRED"
  | "SUBJECT_ACCESS_DENIED"
  | "SUBJECT_UNAVAILABLE"
  | "DEPARTMENT_CHANGE_REQUIRES_APPROVAL"
  | "SUBJECT_CHANGE_RESTRICTED"
  | "NOTE_NOT_FOUND";

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: DomainErrorCode,
    message: string,
    statusCode: number,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function isDomainError(err: unknown): err is DomainError {
  return err instanceof DomainError;
}

export const Errors = {
  unauthorized: (message = "Authentication required") =>
    new DomainError("UNAUTHORIZED", message, 401),

  accountInactive: (message = "Your account has been deactivated by an administrator.") =>
    new DomainError("ACCOUNT_INACTIVE", message, 403),

  forbidden: (
    message = "Administrator access required",
    code: DomainErrorCode = "FORBIDDEN"
  ) => new DomainError(code, message, 403),

  notFound: (message = "Requested resource was not found", code: DomainErrorCode = "NOT_FOUND") =>
    new DomainError(code, message, 404),

  topicLocked: (
    message = "This topic is locked. Score at least 90% on the preceding topic to unlock it."
  ) => new DomainError("TOPIC_LOCKED", message, 403),

  conflict: (message: string, code: DomainErrorCode = "CONFLICT") =>
    new DomainError(code, message, 409),

  unprocessable: (message: string, code: DomainErrorCode = "UNPROCESSABLE_ENTITY") =>
    new DomainError(code, message, 422),

  validation: (message: string, details?: Record<string, unknown>) =>
    new DomainError("VALIDATION_ERROR", message, 400, details),

  rateLimited: (message = "Too many requests. Please slow down.", retryAfterSeconds = 60) =>
    new DomainError("RATE_LIMITED", message, 429, { retryAfterSeconds }),

  internal: (message = "An unexpected server error occurred. Please try again.") =>
    new DomainError("INTERNAL_ERROR", message, 500),
};
