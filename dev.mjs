import { createServer } from "vite";
import { spawn } from "node:child_process";
import { watch } from "node:fs";
import electron from "electron";

const server = await createServer({ root: "apps/desktop", server: { host: "127.0.0.1" } });
await server.listen();
server.printUrls();
const port = server.httpServer.address().port;
let child,
  restart = false,
  stopping = false,
  timer;

/** Restart only Electron on main-process edits, leaving Vite running. */
const watcher = watch(".", (_, name) => {
  if (
    ![
      "main.mjs",
      "cursor.mjs",
      "trackpad.mjs",
      "guest.mjs",
      "photos.mjs",
      "shutter.mjs",
      "sony.mjs",
      "records.mjs",
    ].includes(name) ||
    stopping
  )
    return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    restart = true;
    child.kill();
  }, 150);
});

/** Launch the desktop process against this server's loopback port. */
function launch() {
  child = spawn(electron, [".", "--dev-port=" + port], { stdio: "inherit" });
  child.once("exit", async (code) => {
    if (restart && !stopping) {
      restart = false;
      launch();
      return;
    }
    clearTimeout(timer);
    watcher.close();
    await server.close();
    process.exitCode = code ?? 0;
  });
}
/** Close the desktop child when the terminal stops the development task. */
function stop() {
  stopping = true;
  child.kill();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
launch();
