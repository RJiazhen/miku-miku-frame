import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { unzipSync } from "three/addons/libs/fflate.module.js";

const platform =
  process.platform === "darwin" ? "Mac" : process.platform === "win32" ? "Win64" : undefined;
if (!platform) throw Error("仅支持 macOS 和 Windows x64");
const downloads = join(homedir(), "Downloads");
const pattern = new RegExp("^CrSDK_v[0-9._a-z]+_" + platform + "\\.zip$");
const latest = process.argv[2]
  ? undefined
  : readdirSync(downloads)
      .filter((name) => pattern.test(name))
      .sort()
      .at(-1);
const archive = process.argv[2] || (latest && join(downloads, latest));
if (!archive) throw Error("未找到 Sony Camera Remote SDK，请传入官方 ZIP 路径");
console.log(archive);
const nested = unzipSync(readFileSync(archive), {
  filter: (entry) => entry.name === "RemoteCli.zip",
})["RemoteCli.zip"];
if (!nested) throw Error("SDK 缺少 RemoteCli.zip");
const files = unzipSync(nested, {
  filter: (entry) =>
    /^(app\/CRSDK|external\/crsdk(\/CrAdapter)?)\/[\w.-]+\.(h|hpp|lib|dll|dylib)$/i.test(
      entry.name,
    ),
});
const core = platform === "Mac" ? "libCr_Core.dylib" : "Cr_Core.lib";
if (!files["external/crsdk/" + core] || !files["app/CRSDK/CameraRemote_SDK.h"])
  throw Error("SDK 平台或目录结构不匹配");
const sdk = resolve("temp/sony-sdk", platform);
const build = resolve("temp/sony-build");
for (const [name, data] of Object.entries(files)) {
  const path = join(sdk, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}
execFileSync(
  "cmake",
  [
    "-S",
    "adapters/sony",
    "-B",
    build,
    "-UCR_CORE",
    "-UCR_HEADERS",
    "-DSONY_SDK=" + sdk,
    "-DCMAKE_BUILD_TYPE=Release",
    ...(platform === "Win64" ? ["-A", "x64"] : []),
  ],
  { stdio: "inherit" },
);
execFileSync("cmake", ["--build", build, "--config", "Release"], { stdio: "inherit" });
