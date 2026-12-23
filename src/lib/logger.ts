export type LogLevel = "info" | "warn" | "error";

export interface LogPayload {
  event: string;
  requestId?: string;
  [key: string]: unknown;
}

const REDACTED_KEYS = new Set([
  "summary",
  "followUpPlan",
  "password",
  "token",
  "secret",
  "databaseUrl",
]);

function sanitize(obj: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (REDACTED_KEYS.has(k)) {
      clean[k] = "[REDACTED]";
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export function log(level: LogLevel, payload: LogPayload): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: "seansflow",
    ...sanitize(payload),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}
