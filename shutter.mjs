import { sonyBridge } from "./sony.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isAbsolute, join, resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { app, nativeImage } from "electron";

const execute = promisify(execFile);

/** The launch environment selects a trusted adapter. Renderer requests never provide commands. */
export async function createShutter(test, dir) {
  const program = process.env.MMF_SHUTTER;
  let sony;
  if (!test) {
    const local = join(
      app.getAppPath(),
      "temp/sony-build/bin",
      process.platform === "win32" ? "mmf-sony.exe" : "mmf-sony",
    );
    sony = sonyBridge(
      process.env.MMF_SONY_SDK ||
        (!program && !app.isPackaged && existsSync(local) ? local : undefined),
    );
  } else if (process.argv.includes("--sony-test")) {
    const file = join(dir, "fixture.jpg");
    await writeFile(file, testJpeg());
    sony = sonyBridge(process.execPath, [resolve("scripts/sony-fixture.mjs"), file]);
  }
  const enabled = !!sony || test || !!(program && isAbsolute(program));
  /** Generate one high-resolution source for simulated shutters. */
  function testJpeg() {
    const raw = Buffer.alloc(1920 * 1080 * 4, 255);
    return nativeImage.createFromBitmap(raw, { width: 1920, height: 1080 }).toJPEG(90);
  }
  let pending = false;
  /** Trigger once, retain the untouched JPEG and return its bytes for compositing. */
  async function take() {
    if (!enabled || pending) throw Error("Shutter unavailable");
    pending = true;
    try {
      let bytes;
      if (sony) {
        bytes = await sony.capture();
      } else if (test) {
        bytes = testJpeg();
      } else {
        const { stdout } = await execute(program, ["capture"], {
          encoding: "buffer",
          maxBuffer: 64 * 1024 * 1024,
          timeout: 30000,
          windowsHide: true,
        });
        bytes = stdout;
      }
      if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
        throw Error("Expected one JPEG");
      const folder = join(dir, "originals");
      await mkdir(folder, { recursive: true });
      const original = Date.now() + "-" + randomUUID() + ".jpg";
      await writeFile(join(folder, original), bytes, {
        flag: "wx",
      });
      return { bytes, original };
    } finally {
      pending = false;
    }
  }
  return { enabled, sony, take };
}
