import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { validateBytes } from "gltf-validator";

/** Check saved links, deduplication and the scene actually written by the export menu. */
export async function verifyScene(folder) {
  const models = await readdir(join(folder, "models"));
  // The test also imports a box and the bundled VRM after taking the photos.
  const captured = new Set();
  let placeholder;
  for (const filename of await readdir(join(folder, "scenes"))) {
    const shot = JSON.parse(await readFile(join(folder, "scenes", filename), "utf8"));
    captured.add(shot.model.asset);
    if (shot.input.source === "placeholder") {
      const name = "MikuMikuFrame-" + shot.photo.slice(0, -4) + ".gltf";
      placeholder = JSON.parse(await readFile(join(folder, "exports", name), "utf8"));
    }
    const original = await readFile(join(folder, "originals", shot.original));
    if (
      !models.includes(shot.model.asset) ||
      !shot.character.pose ||
      !shot.camera.fov ||
      !shot.lighting.brightness ||
      original.equals(await readFile(join(folder, shot.photo)))
    )
      throw Error("Invalid archived shot");
  }
  const frame = placeholder?.nodes.find((node) => node.name === "Photo Placeholder");
  if (!frame) throw Error("Missing offline photo frame");
  if (placeholder.extensions?.KHR_lights_punctual?.lights.length !== 3)
    throw Error("Inactive rig exported");
  if (!placeholder.extensions?.KHR_lights_punctual?.lights.some((lamp) => lamp.type === "point" && lamp.intensity === 3.5))
    throw Error("Missing custom point source in offline scene");
  const surface = placeholder.meshes[frame.mesh].primitives[0];
  const material = placeholder.materials[surface.material];
  const bounds = placeholder.accessors[surface.attributes.POSITION];
  const lens = placeholder.cameras[0].perspective;
  const height = -2 * frame.translation[2] * Math.tan(lens.yfov / 2);
  if (material.name !== "Replace Photo Here" || !material.pbrMetallicRoughness.baseColorTexture ||
      Math.abs(bounds.max[1] - bounds.min[1] - height) > 1e-4 ||
      Math.abs(bounds.max[0] - bounds.min[0] - height * lens.aspectRatio) > 1e-4)
    throw Error("Offline photo frame does not match the camera");
  if (captured.size !== 1) throw Error("Shots lost their shared model");
  const formats = models
    .map((name) => name.split(".").pop())
    .sort()
    .join(",");
  if (formats !== (models.some((name) => name.endsWith(".zip")) ? "glb,vrm,zip" : "glb,vrm"))
    throw Error("Missing or duplicated model history assets");
  const file = (await readdir(join(folder, "exports"))).find((name) => name.endsWith(".glb"));
  const bytes = await readFile(join(folder, "exports", file));
  const base = file.slice(0, -4);
  const id = base.slice("MikuMikuFrame-".length);
  const shot = JSON.parse(await readFile(join(folder, "scenes", id + ".json"), "utf8"));
  const composite = await readFile(join(folder, "exports", base + ".png"));
  const raw = await readFile(
    join(folder, "exports", base + "-original." + shot.original.split(".").pop()),
  );
  if (
    !composite.equals(await readFile(join(folder, shot.photo))) ||
    !raw.equals(await readFile(join(folder, "originals", shot.original)))
  )
    throw Error("Downloaded photo mismatch");
  const projects = await readdir(join(folder, "projects"));
  if (projects.length !== 2 || !projects.includes(file)) throw Error("Incorrect history project");
  const textProject = JSON.parse(await readFile(join(folder, "projects", base + ".gltf"), "utf8"));
  if (
    !textProject.cameras?.length ||
    !textProject.skins?.length ||
    !textProject.buffers?.[0].uri?.startsWith("data:")
  )
    throw Error("Invalid glTF project");
  const project = await readFile(join(folder, "projects", file));
  if (project.toString("ascii", 0, 4) !== "glTF" || project.readUInt32LE(8) !== project.length)
    throw Error("Invalid opened project");
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  if (
    !json.cameras?.length ||
    !json.skins?.length ||
    !json.extensions?.KHR_lights_punctual?.lights?.length ||
    !json.nodes.some((n) => n.name === "Original Photo")
  )
    throw Error("Incomplete scene");
  for (const data of [json, textProject]) {
    const plate = data.nodes.find((n) => n.name === "Original Photo");
    const depth = -plate.translation[2];
    const camera = data.cameras[0].perspective;
    const position = data.accessors[data.meshes[plate.mesh].primitives[0].attributes.POSITION];
    const height = position.max[1] - position.min[1];
    if (
      !(depth > camera.znear && depth < camera.zfar * 0.8) ||
      Math.abs(height / depth - 2 * Math.tan(camera.yfov / 2)) > 1e-5 ||
      Math.abs(camera.yfov - (shot.camera.fov * Math.PI) / 180) > 1e-6 ||
      Math.abs(camera.aspectRatio - shot.camera.aspect) > 1e-6
    )
      throw Error("Photo plane or camera differs from capture");
  }
  const result = await validateBytes(new Uint8Array(bytes), { maxIssues: 10000 });
  console.log(
    "GLB validation",
    result.issues.numErrors,
    "errors",
    result.issues.numWarnings,
    "warnings",
  );
  if (result.issues.numErrors)
    throw Error(JSON.stringify(result.issues.messages.filter((m) => m.severity === 0).slice(0, 3)));
}
