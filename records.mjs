import { openFile } from "./adapters/open/index.mjs";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { dialog, shell } from "electron";

const png = Buffer.from("89504e470d0a1a0a", "hex");
export const modelKey = /^[0-9a-f]{64}\.(vrm|glb|zip)$/;
const originalName = /^\d{13}-[0-9a-f-]{36}\.(jpg|png)$/;
const headers = { "Access-Control-Allow-Origin": "*" };

/** Publish complete files only. No renderer-supplied filesystem paths are accepted. */
async function publish(file, data) {
  const temp = file + "." + randomUUID() + ".part";
  await writeFile(temp, data, { flag: "wx" });
  await rename(temp, file);
}

/** Store one immutable model per distinct source, shared by successive photos. */
export async function archiveModel(dir, request, extension) {
  if (!["vrm", "glb", "zip"].includes(extension)) throw Error("Invalid format");
  const data = Buffer.from(await request.arrayBuffer());
  if (!data.length || data.length > 128 * 1024 * 1024) throw Error("Invalid asset");
  const id = createHash("sha256").update(data).digest("hex") + "." + extension;
  const folder = join(dir, "models");
  await mkdir(folder, { recursive: true });
  const file = join(folder, id);
  const existing = await stat(file).catch(() => null);
  if (existing?.size !== data.length) await publish(file, data);
  return Response.json(id, { headers });
}

/** Link the source, scene and output under one shot id before publishing the history thumbnail. */
export async function storeRecord(dir, request) {
  const form = await request.formData();
  const composite = Buffer.from(await form.get("photo").arrayBuffer());
  const record = JSON.parse(form.get("scene"));
  if (!composite.subarray(0, 8).equals(png) || record.version !== 1) throw Error("Invalid record");
  if (record.model.asset !== null) {
    if (!modelKey.test(record.model.asset)) throw Error("Invalid model");
    await stat(join(dir, "models", record.model.asset));
  }
  const id = Date.now() + "-" + randomUUID();
  const original = form.get("original");
  if (original) {
    const data = Buffer.from(await original.arrayBuffer());
    if (!data.subarray(0, 8).equals(png)) throw Error("Expected original PNG");
    record.original = id + ".png";
    await mkdir(join(dir, "originals"), { recursive: true });
    await publish(join(dir, "originals", record.original), data);
  } else {
    if (!originalName.test(record.original)) throw Error("Missing original");
    await stat(join(dir, "originals", record.original));
  }
  record.photo = id + ".png";
  await mkdir(join(dir, "scenes"), { recursive: true });
  await publish(join(dir, "scenes", id + ".json"), JSON.stringify(record, null, 2));
  await publish(join(dir, record.photo), composite);
  return Response.json(record.photo, { headers });
}

/** Resolve assets exclusively from a validated history entry, including after a model switch. */
export async function recordRoute(dir, name, part, request, test) {
  const id = name.slice(0, -4);
  const path = join(dir, "scenes", id + ".json");
  const photo = part === "photo";
  const scene = photo ? null : await readFile(path).catch(() => null);
  if (!photo && !scene) return new Response(null, { status: 404, headers });
  const record = scene ? JSON.parse(scene) : null;
  if (request.method === "GET" && record) {
    if (part === "scene") return new Response(scene, { headers });
    if (part === "original" && originalName.test(record.original))
      return new Response(await readFile(join(dir, "originals", record.original)), { headers });
    if (part === "asset" && modelKey.test(record.model.asset))
      return new Response(await readFile(join(dir, "models", record.model.asset)), { headers });
  }
  if (request.method === "POST" && ["open-glb", "open-gltf", "reveal"].includes(part)) {
    // Resolve only fixed project paths under the local archive. Reopening must not replace the user's edits.
    const folder = join(dir, "projects");
    const base = join(folder, "MikuMikuFrame-" + id);
    /** Keep both versions independently editable and reveal the most recently saved one. */
    async function locate(extension) {
      const path = base + extension;
      const info = await stat(path).catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      });
      return { path, info };
    }
    const gltf = part === "open-gltf";
    let selected = await locate(gltf ? ".gltf" : ".glb");
    if (part === "reveal") {
      const other = await locate(".gltf");
      if (other.info && (!selected.info || other.info.mtimeMs > selected.info.mtimeMs))
        selected = other;
    }
    const { path: project, info: exists } = selected;
    if (!exists) {
      const bytes = Buffer.from(await request.arrayBuffer());
      if (!bytes.length) return new Response(null, { status: 202, headers });
      if (gltf) {
        const data = JSON.parse(bytes.toString("utf8"));
        if (
          data.asset?.version !== "2.0" ||
          !data.scenes?.length ||
          [...(data.buffers ?? []), ...(data.images ?? [])].some(
            (item) => item.uri && !item.uri.startsWith("data:"),
          )
        )
          throw Error("Invalid embedded glTF");
      } else if (
        bytes.length < 20 ||
        bytes.toString("ascii", 0, 4) !== "glTF" ||
        bytes.readUInt32LE(4) !== 2 ||
        bytes.readUInt32LE(8) !== bytes.length
      )
        throw Error("Invalid GLB");
      await mkdir(folder, { recursive: true });
      await publish(project, bytes);
    }
    if (part === "reveal") {
      if (!test) shell.showItemInFolder(project);
    } else if (!test) {
      try {
        await openFile(project);
      } catch (error) {
        return new Response(null, { status: error.code === "BLENDER_IMPORT" ? 422 : 409, headers });
      }
    }
    return Response.json(true, { headers });
  }
  if (request.method === "POST" && ["photo", "glb", "gltf", "zip", "raw"].includes(part)) {
    const raw = part === "raw";
    if (raw && !originalName.test(record.original)) throw Error("Invalid source");
    const ext = photo ? "png" : raw ? record.original.split(".").pop() : part;
    const filename = "MikuMikuFrame-" + id + (raw ? "-original" : "") + "." + ext;
    let filePath;
    if (test) {
      await mkdir(join(dir, "exports"), { recursive: true });
      filePath = join(dir, "exports", filename);
    } else {
      const result = await dialog.showSaveDialog({
        title: photo ? "下载合成图" : raw ? "下载无模型原片" : "导出拍摄记录",
        defaultPath: filename,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (result.canceled || !result.filePath) return new Response(null, { status: 204, headers });
      filePath = result.filePath;
    }
    const data = photo
      ? await readFile(join(dir, name))
      : raw
        ? await readFile(join(dir, "originals", record.original))
        : Buffer.from(await request.arrayBuffer());
    await publish(filePath, data);
    return Response.json(true, { headers });
  }
  return new Response(null, { status: 400, headers });
}
