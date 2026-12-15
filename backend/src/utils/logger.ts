type LogLevel = "INFO" | "WARN" | "ERROR";

function serializeError(err: unknown) {
  if (!(err instanceof Error)) return err ? { message: String(err) } : undefined;
  return {
    name: err.name,
    message: err.message,
    stack: process.env.NODE_ENV === "production" ? undefined : err.stack,
  };
}

function writeLog(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
  err?: unknown
) {
  const payload = {
    severity: level,
    timestamp: new Date().toISOString(),
    message,
    ...(meta ?? {}),
    ...(err !== undefined ? { error: serializeError(err) } : {}),
  };
  const line = JSON.stringify(payload);
  if (level === "ERROR") {
    console.error(line);
  } else if (level === "WARN") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => writeLog("INFO", message, meta),
  warn: (message: string, meta?: Record<string, unknown>, err?: unknown) =>
    writeLog("WARN", message, meta, err),
  error: (message: string, meta?: Record<string, unknown>, err?: unknown) =>
    writeLog("ERROR", message, meta, err),
};
