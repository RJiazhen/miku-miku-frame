import { registerPhotos } from "./photos.mjs";
import { mkdirSync, mkdtempSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { configureGuest } from "./guest.mjs";
import { app, BrowserWindow, nativeImage } from "electron";
import { resolve } from "node:path";
import { getLogFile, initLogger, writeLog } from "./logger.mjs";
app.setName("MikuMikuFrame");
const test = process.argv.includes("--verify");
if (test) {
  mkdirSync(resolve("temp"), { recursive: true });
  app.setPath("sessionData", mkdtempSync(resolve("temp", "session-")));
  app.setPath("logs", resolve("temp", "logs"));
  app.commandLine.appendSwitch("use-fake-device-for-media-stream", "device-count=2");
  app.commandLine.appendSwitch("use-fake-ui-for-media-stream");
}
initLogger();
/** Serialize an error or rejection value for one log line. */
function describeError(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}${error.stack ? "\n" + error.stack : ""}`;
  return String(error);
}
writeLog(
  "info",
  "main",
  `startup version=${app.getVersion()} electron=${process.versions.electron} platform=${process.platform} arch=${process.arch} packaged=${app.isPackaged} log=${getLogFile()}`,
);
process.on("uncaughtException", (error) => {
  writeLog("error", "main", "uncaughtException " + describeError(error));
});
process.on("unhandledRejection", (reason) => {
  writeLog("error", "main", "unhandledRejection " + describeError(reason));
});
app.on("child-process-gone", (_event, details) => {
  writeLog("error", "main", "child-process-gone " + JSON.stringify(details));
});
app.on("before-quit", () => writeLog("info", "main", "before-quit"));
app.whenReady().then(async () => {
  const { dir, key } = await registerPhotos(test);
  const window = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 840,
    minHeight: 600,
    show: !test || process.platform === "win32",
    webPreferences: { backgroundThrottling: false },
  });
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("console-message", ({ level, message, lineNumber, sourceId }) => {
    const severity = level === "error" ? "error" : level === "warning" ? "warn" : "info";
    writeLog(severity, "renderer", `${message}${sourceId ? ` (${sourceId}:${lineNumber})` : ""}`);
  });
  window.webContents.on("did-finish-load", () => writeLog("info", "window", "did-finish-load"));
  window.webContents.on("did-fail-load", (_event, code, description, url) => {
    writeLog("error", "window", `did-fail-load ${code} ${description} ${url}`);
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    writeLog("error", "window", "render-process-gone " + JSON.stringify(details));
  });
  window.webContents.on("unresponsive", () => writeLog("warn", "window", "unresponsive"));
  window.webContents.session.setPermissionRequestHandler(
    (_webContents, permission, callback, details) => {
      writeLog(
        "info",
        "permission",
        `${permission} media=${(details.mediaTypes ?? []).join(",")} url=${details.requestingUrl ?? ""}`,
      );
      callback(true);
    },
  );
  configureGuest(window, test);
  if (test) {
    setTimeout(() => app.exit(1), 90000);
    window.webContents.session.on("will-download", (e) => {
      e.preventDefault();
      app.exit(1);
    });
    window.webContents.on("console-message", async ({ message: msg }) => {
      console.log(msg);
      if (msg === "PASS") {
        const names = (await readdir(dir)).filter((n) => n.endsWith(".png"));
        console.log(dir, names.length);
        try {
          await (await import("./scripts/verify-scene.mjs")).verifyScene(dir);
        } catch (error) {
          console.error(error);
          app.exit(1);
          return;
        }
        const valid =
          names.length === 4 &&
          (await readdir(resolve(dir, "originals"))).length === 4 &&
          (await readdir(resolve(dir, "scenes"))).length === 4 &&
          names.every((name) => {
            const { width, height } = nativeImage.createFromPath(resolve(dir, name)).getSize();
            return (width === 1280 && height === 720) || (width === 1920 && height === 1080);
          });
        app.exit(valid ? 0 : 1);
      }
    });
  }
  const port = process.argv.find((arg) => arg.startsWith("--dev-port="))?.split("=")[1];
  if (!test && !app.isPackaged && port && /^\d{1,5}$/.test(port)) {
    void window.loadURL("http://127.0.0.1:" + port + "/?photos=" + key);
    return;
  }
  window.loadFile("apps/desktop/dist/index.html", {
    query: { photos: key },
    hash: test ? "verify" : "",
  });
});
app.on("window-all-closed", () => app.quit());
