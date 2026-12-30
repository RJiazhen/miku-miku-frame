import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { extname } from "node:path";

const execute = promisify(execFile);
// NSWorkspace resolves per-file overrides as well as extension defaults.
const lookup = `ObjC.import("AppKit");
function run(args) {
  const url=$.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.fileURLWithPath(args[0]));
  if(url.isNil()) return "";
  const bundle=$.NSBundle.bundleWithURL(url);
  return JSON.stringify({id:ObjC.unwrap(bundle.bundleIdentifier),executable:ObjC.unwrap(bundle.executableURL.path)});
}`;

/** Query the current user association without parsing or executing registry commands. */
async function windowsDefault(file) {
  const { default: koffi } = await import("koffi");
  const query = koffi
    .load("Shlwapi.dll")
    .func(
      "long __stdcall AssocQueryStringW(uint32_t, uint32_t, const char16_t *, const char16_t *, void *, _Inout_ uint32_t *)",
    );
  const size = [32768];
  const output = Buffer.alloc(size[0] * 2);
  // ASSOCSTR_EXECUTABLE = 2. Length includes the UTF-16 terminator.
  if (query(0, 2, extname(file), "open", output, size) !== 0 || size[0] < 2) return null;
  return { executable: output.toString("utf16le", 0, (size[0] - 1) * 2) };
}

/** Resolve at click time so a changed system preference takes effect immediately. */
export async function defaultApp(file) {
  if (process.platform === "win32") return windowsDefault(file);
  if (process.platform !== "darwin") return null;
  const { stdout } = await execute("/usr/bin/osascript", ["-l", "JavaScript", "-e", lookup, file], {
    timeout: 5000,
  });
  return stdout.trim() ? JSON.parse(stdout) : null;
}
