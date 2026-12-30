/** Convert an unknown thrown value into log-safe fields. */
export function errorDetails(error: unknown) {
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { message: String(error) };
}
/** Emit a diagnostic event that the main process persists in the production log file. */
export function logEvent(event: string, details?: Record<string, unknown>) {
  console.info("[mmf] " + event + (details ? " " + JSON.stringify(details) : ""));
}
/** Emit a diagnostic failure that the main process persists in the production log file. */
export function logFailure(event: string, details?: Record<string, unknown>) {
  console.error("[mmf] " + event + (details ? " " + JSON.stringify(details) : ""));
}
