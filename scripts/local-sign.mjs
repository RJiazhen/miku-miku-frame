import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

/** Locally built Apple Silicon apps need a fresh ad-hoc signature and camera entitlement after repackaging. */
export default function signLocal(context) {
  if (
    context.electronPlatformName !== "darwin" ||
    process.env.CSC_IDENTITY_AUTO_DISCOVERY !== "false"
  )
    return;
  const path = join(context.appOutDir, "MikuMikuFrame.app");
  const entitlements = join(context.packager.projectDir, "build/entitlements.mac.plist");
  const frameworks = join(path, "Contents", "Frameworks");
  for (const name of readdirSync(frameworks).filter((item) => item.endsWith(".app"))) {
    execFileSync(
      "/usr/bin/codesign",
      ["--force", "--sign", "-", "--entitlements", entitlements, join(frameworks, name)],
      { stdio: "inherit" },
    );
  }
  execFileSync(
    "/usr/bin/codesign",
    ["--force", "--deep", "--sign", "-", "--entitlements", entitlements, path],
    { stdio: "inherit" },
  );
}
