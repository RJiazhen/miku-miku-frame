import { execFile } from "node:child_process";
import { promisify } from "node:util";
import koffi from "koffi";

const execute = promisify(execFile);
let windowsProbe;

/** Read the Windows pointer-device type, not the presence of a touchscreen. */
function makeWindowsProbe() {
  const info = koffi.struct("MMFPointerDeviceInfo", {
    displayOrientation: "uint32_t", device: "void *", pointerDeviceType: "uint32_t",
    monitor: "void *", startingCursorId: "uint32_t", maxActiveContacts: "uint16_t",
    productString: koffi.array("uint16_t", 520),
  });
  const list = koffi.load("user32.dll").func("int __stdcall GetPointerDevices(uint32_t *count, void *devices)");
  return () => {
    const count = new Uint32Array(1);
    if (!list(count, null) || !count[0] || count[0] > 1024) return false;
    const size = koffi.sizeof(info);
    const data = Buffer.alloc(count[0] * size);
    if (!list(count, data)) return false;
    const type = koffi.offsetof(info, "pointerDeviceType");
    for (let i = 0; i < count[0]; i++)
      if (data.readUInt32LE(i * size + type) === 4) return true;
    return false;
  };
}

export function macTrackpad(output) {
  return /"Product"\s*=\s*"[^"]*(?:trackpad|touchpad)/i.test(output) ||
    output.split("\n").some(line => line.includes('"DeviceUsagePairs"') &&
      line.split("}").some(pair => /"DeviceUsagePage"\s*=\s*13\b/.test(pair) && /"DeviceUsage"\s*=\s*5\b/.test(pair)));
}

/** Detection is advisory. Never send the device inventory to the renderer. */
export async function hasTrackpad() {
  try {
    if (process.platform === "win32") return (windowsProbe ??= makeWindowsProbe())();
    if (process.platform === "darwin") {
      const { stdout } = await execute("/usr/sbin/ioreg", ["-r", "-c", "IOHIDDevice", "-d", "1", "-l"], {
        maxBuffer: 8 * 1024 * 1024, timeout: 2500,
      });
      return macTrackpad(stdout);
    }
  } catch { /* Unknown devices retain mouse hints and full gesture support. */ }
  return false;
}
