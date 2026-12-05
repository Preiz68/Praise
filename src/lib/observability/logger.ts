export type LogSeverity = "DEBUG" | "INFO" | "WARNING" | "ERROR";

export interface LogContext {
  requestId?: string;
  userId?: string;
  route?: string;
  code?: string;
  durationMs?: number;
  [key: string]: unknown;
}

function serializeError(err: unknown): Record<string, unknown> | undefined {
  if (!err) return undefined;
  if (err instanceof Error) {
    return {
      name: err.name,
      message: err.message,
      ...(process.env.NODE_ENV !== "production" && err.stack ? { stack: err.stack } : {}),
    };
  }
  return { raw: String(err) };
}

function emit(severity: LogSeverity, message: string, context?: LogContext, err?: unknown) {
  if (process.env.NODE_ENV === "test" && severity !== "ERROR") {
    return;
  }

  const entry = {
    severity,
    timestamp: new Date().toISOString(),
    message,
    ...context,
    ...(err !== undefined ? { error: serializeError(err) } : {}),
  };

  const serialized = JSON.stringify(entry);
  if (severity === "ERROR") {
    console.error(serialized);
  } else if (severity === "WARNING") {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

export const logger = {
  debug: (message: string, context?: LogContext) => emit("DEBUG", message, context),
  info: (message: string, context?: LogContext) => emit("INFO", message, context),
  warn: (message: string, context?: LogContext, err?: unknown) =>
    emit("WARNING", message, context, err),
  error: (message: string, context?: LogContext, err?: unknown) =>
    emit("ERROR", message, context, err),
};
