import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

const MAX_LOG_BYTES = 5 * 1024 * 1024;
let logFile = "";
let ready = false;

/** Prepare the persistent production log file under the platform log directory. */
export function initLogger() {
  if (ready) return logFile;
  const dir = app.getPath("logs");
  mkdirSync(dir, { recursive: true });
  logFile = join(dir, "main.log");
  try {
    if (statSync(logFile).size > MAX_LOG_BYTES) {
      const previous = join(dir, "main.old.log");
      rmSync(previous, { force: true });
      renameSync(logFile, previous);
    }
  } catch {
    // A missing log file needs no rotation.
  }
  ready = true;
  return logFile;
}

/** Return the active log file path, initializing the logger when needed. */
export function getLogFile() {
  return ready ? logFile : initLogger();
}

/** Append one timestamped line without letting disk failures interrupt the application. */
export function writeLog(level, source, message) {
  if (!ready) initLogger();
  const text = String(message).replace(/\r?\n/g, " | ");
  try {
    appendFileSync(logFile, `${new Date().toISOString()} [${level}] [${source}] ${text}\n`);
  } catch {
    // Diagnostics must never break capture or shutdown.
  }
  return text;
}
