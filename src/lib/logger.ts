type Level = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const REDACTED_KEYS = /token|password|secret|authorization|cookie|address|email/i;

function currentLevel(): Level {
  const value = process.env.LOG_LEVEL;
  return value === "debug" || value === "info" || value === "warn" || value === "error" ? value : "info";
}

function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, REDACTED_KEYS.test(key) ? "[redacted]" : value]));
}

function write(level: Level, message: string, fields: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[currentLevel()]) return;
  const line = JSON.stringify({ level, time: new Date().toISOString(), message, ...redact(fields) });
  if (level === "error" || level === "warn") console.error(line);
  else process.stdout.write(`${line}\n`);
}

export type ErrorReporter = (error: unknown, context: Record<string, unknown>) => void;

let errorReporter: ErrorReporter | undefined;

export function setErrorReporter(reporter: ErrorReporter): void {
  errorReporter = reporter;
}

export const logger = {
  debug: (message: string, fields: Record<string, unknown> = {}) => write("debug", message, fields),
  info: (message: string, fields: Record<string, unknown> = {}) => write("info", message, fields),
  warn: (message: string, fields: Record<string, unknown> = {}) => write("warn", message, fields),
  error: (message: string, error: unknown, fields: Record<string, unknown> = {}) => {
    const detail = error instanceof Error ? { error_name: error.name, error_message: error.message, stack: error.stack } : { error_message: String(error) };
    write("error", message, { ...fields, ...detail });
    errorReporter?.(error, fields);
  },
};
