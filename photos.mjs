import { modelKey, archiveModel, storeRecord, recordRoute } from "./records.mjs";
import { createShutter } from "./shutter.mjs";
import { getLogFile } from "./logger.mjs";
import { app, protocol, nativeImage } from "electron";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "mmf",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);
const valid = /^\d{13}-[a-f0-9-]{36}\.png$/;
const cors = { "Access-Control-Allow-Origin": "*" };

/** Limit photo requests to the operator's local protocol and generated file names. */
export async function registerPhotos(test) {
  if (test) await mkdir(resolve("temp"), { recursive: true });
  const dir = test
    ? await mkdtemp(resolve("temp", "photos-"))
    : join(app.getPath("userData"), "photos");
  await mkdir(dir, { recursive: true });
  const asset = test ? join(dir, "testing-model") : join(app.getPath("userData"), "model.bin");
  if (test && process.argv.includes("--pmx"))
    await copyFile(
      resolve(existsSync("temp/durles.zip") ? "temp/durles.zip" : "temp/model.zip"),
      asset,
    );
  const shutter = await createShutter(test, dir);
  if (shutter.sony) app.once("before-quit", () => shutter.sony.close());
  const key = randomUUID();
  protocol.handle("mmf", async (request) => {
    const url = new URL(request.url);
    const name = url.pathname.slice(1);
    if (url.hostname !== key) return new Response(null, { status: 403 });
    try {
      if (name === "diagnostics" && request.method === "GET") {
        return Response.json(
          {
            version: app.getVersion(),
            logFile: getLogFile(),
            platform: process.platform,
            arch: process.arch,
          },
          { headers: cors },
        );
      }
      if (name === "trackpad" && request.method === "GET") {
        const { hasTrackpad } = await import("./trackpad.mjs");
        return Response.json(await hasTrackpad(), { headers: cors });
      }
      if (name === "cursor-wrap" && request.method === "POST") {
        const { wrapCursor } = await import("./cursor.mjs");
        return Response.json(!test && wrapCursor(url.searchParams.get("edge")), { headers: cors });
      }
      if (name === "sony" && shutter.sony) {
        if (request.method === "GET")
          return Response.json(await shutter.sony.status(), { headers: cors });
        if (request.method === "POST") {
          await shutter.sony.disconnect();
          return new Response(null, { status: 204, headers: cors });
        }
      }
      if (name === "shutter") {
        if (request.method === "GET")
          return Response.json(
            { enabled: shutter.enabled, sony: !!shutter.sony },
            { headers: cors },
          );
        if (request.method === "POST") {
          const { bytes, original } = await shutter.take();
          return new Response(bytes, {
            headers: {
              ...cors,
              "Content-Type": "image/jpeg",
              "Access-Control-Expose-Headers": "X-Original",
              "X-Original": original,
            },
          });
        }
      }
      if (name === "archive" && request.method === "POST")
        return await archiveModel(dir, request, url.searchParams.get("format"));
      if (valid.test(name) && url.searchParams.has("part"))
        return await recordRoute(dir, name, url.searchParams.get("part"), request, test);
      if (request.method === "GET" && modelKey.test(name))
        return new Response(await readFile(join(dir, "models", name)), { headers: cors });
      if (name === "model" && request.method === "HEAD")
        return new Response(null, { status: existsSync(asset) ? 200 : 204, headers: cors });
      if (name === "model" && request.method === "GET") {
        try {
          return new Response(await readFile(asset), { headers: cors });
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          return new Response(null, { status: 204, headers: cors });
        }
      }
      if (!name && request.method === "GET") {
        const list = (await readdir(dir))
          .filter((item) => valid.test(item))
          .sort()
          .reverse();
        return Response.json(list, { headers: cors });
      }
      if (!name && request.method === "POST") return await storeRecord(dir, request);
      if (request.method === "GET" && valid.test(name)) {
        const png = await readFile(join(dir, name));
        const thumb = url.search === "?thumb";
        const data = thumb
          ? nativeImage.createFromBuffer(png).resize({ width: 340 }).toJPEG(83)
          : png;
        return new Response(data, {
          headers: { ...cors, "Content-Type": thumb ? "image/jpeg" : "image/png" },
        });
      }
      return new Response(null, { status: 404, headers: cors });
    } catch (err) {
      console.error(err);
      return new Response(null, { status: 500, headers: cors });
    }
  });
  return { dir, key };
}
