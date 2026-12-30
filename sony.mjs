import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { dirname, join, isAbsolute } from "node:path";
import { mkdtemp, readdir, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

/** Serialize a single USB camera session. Never retry a failed shutter command. */
export function sonyBridge(program, fixture) {
  if (!program || !isAbsolute(program)) return;
  let child,
    folder,
    pending,
    starting,
    closing = false;
  /** Reject any in-flight request when a helper disconnects. */
  function stop() {
    const proc = child;
    child = undefined;
    if (pending) pending.fail(Error("Sony SDK disconnected"));
    if (proc && proc.exitCode === null) {
      proc.stdin.end("quit\n");
      setTimeout(() => {
        if (proc.exitCode === null) proc.kill();
      }, 4000).unref();
    }
  }
  /** Launch only a configured executable, with a private folder for each connection. */
  async function start() {
    folder = await mkdtemp(join(tmpdir(), "mmf-sony-"));
    const root = folder;
    const proc = spawn(program, fixture || [], {
      cwd: dirname(program),
      windowsHide: true,
      env: {
        ...process.env,
        ...(fixture ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
        MMF_SONY_TRANSFER: root,
      },
      stdio: ["pipe", "pipe", "inherit"],
    });
    child = proc;
    /** Ignore late events from a previous connection. */
    function lost() {
      if (child === proc) stop();
    }
    proc.on("error", lost);
    proc.stdin.on("error", lost);
    proc.once("close", () => {
      lost();
      void rm(root, { recursive: true, force: true }).catch(() => {});
    });
    createInterface({ input: proc.stdout }).on("line", (line) => {
      if (child !== proc || !pending) return;
      const result = /^MMF (status|photo) (\d+(?:\.\d+)?)$/.exec(line);
      if (result && result[1] === pending.kind) pending.done(Number(result[2]));
    });
    if (closing) stop();
  }
  /** Wait for one typed response with a bounded connection and capture timeout. */
  async function request(command) {
    if (!child && !starting)
      starting = start().finally(() => {
        starting = undefined;
      });
    if (starting) await starting;
    if (!child || closing || pending) throw Error("Sony SDK unavailable");
    return new Promise((resolve, reject) => {
      const timer = setTimeout(stop, command === "capture" ? 30000 : 16000);
      pending = {
        kind: command === "capture" ? "photo" : "status",
        /** Finish exactly one command. */
        done(value) {
          clearTimeout(timer);
          pending = undefined;
          resolve(value);
        },
        /** Clear timers before propagating errors. */
        fail(error) {
          clearTimeout(timer);
          pending = undefined;
          reject(error);
        },
      };
      child.stdin.write(command + "\n");
    });
  }
  let queue = Promise.resolve();
  /** Poll and capture in order so an outstanding lens read never drops a shutter. */
  function enqueue(task) {
    const operation = queue.then(task);
    queue = operation.catch(() => {});
    return operation;
  }
  return {
    /** Report a missing focal length separately from a disconnected camera. */
    status() {
      return enqueue(async () => {
        const focal = await request("status");
        return { focal: focal > 0 && focal <= 3000 ? focal : null };
      });
    },
    /** Accept only one completed JPEG from the newly created transfer directory. */
    capture() {
      return enqueue(async () => {
        if (!child) throw Error("Sony SDK not connected");
        const index = await request("capture");
        if (!Number.isSafeInteger(index)) throw Error("Invalid shot");
        const path = join(folder, String(index));
        const items = await readdir(path, { withFileTypes: true });
        if (items.length !== 1 || !items[0].isFile() || !/\.jpe?g$/i.test(items[0].name))
          throw Error("Expected single JPEG");
        const file = join(path, items[0].name);
        if ((await stat(file)).size > 64 * 1024 * 1024) throw Error("JPEG too large");
        return readFile(file);
      });
    },
    /** Release the USB session when the operator closes the camera. */
    disconnect() {
      return enqueue(stop);
    },
    /** Stop permanently during application shutdown. */
    close() {
      closing = true;
      stop();
    },
  };
}
