import * as T from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js";
import { disposeModel, mannequin, readModel } from "./models";
import { photoURL } from "./photos";
import type { SceneRecord } from "./snapshot";

export type Output = "photo" | "open-glb" | "open-gltf" | "reveal" | "glb" | "gltf" | "zip" | "raw";

/** Replace unsupported MToon and PMX shaders with portable textured PBR materials. */
function portable(material: T.Material) {
  if (material instanceof T.MeshStandardMaterial || material instanceof T.MeshBasicMaterial)
    return material;
  const source = material as T.MeshToonMaterial;
  const result = new T.MeshStandardMaterial({
    name: material.name,
    color: source.color ?? 0xffffff,
    map: source.map ?? null,
    side: material.side,
    transparent: material.transparent,
    opacity: material.opacity,
    alphaTest: material.alphaTest,
    roughness: 0.85,
    metalness: 0,
  });
  material.dispose();
  return result;
}

/** Restore the captured rig on an independent model. Never touch the live booth scene. */
function restore(root: T.Object3D, record: SceneRecord) {
  const parent = new T.Group();
  parent.name = "Character";
  new T.Matrix4()
    .fromArray(record.model.transform)
    .decompose(parent.position, parent.quaternion, parent.scale);
  parent.add(root);
  const saved = new Map(record.model.nodes.map((n) => [n.index, n]));
  let i = 0;
  const skins: T.SkinnedMesh[] = [];
  root.traverse((node) => {
    const entry = saved.get(i++);
    node.userData = {};
    if (!entry) return;
    node.matrix.fromArray(entry.matrix);
    node.matrix.decompose(node.position, node.quaternion, node.scale);
    if (!(node instanceof T.Mesh)) return;
    if (node instanceof T.SkinnedMesh) {
      skins.push(node);
      const { skinWeight, skinIndex } = node.geometry.attributes;
      if (skinWeight && skinIndex) {
        for (let vertex = 0; vertex < skinWeight.count; vertex++) {
          // MMD weights may repeat a bone. glTF requires each active joint only once.
          const weights = new Map<number, number>();
          for (let j = 0; j < 4; j++) {
            const joint = skinIndex.getComponent(vertex, j);
            const w = skinWeight.getComponent(vertex, j);
            if (w > 0 && joint >= 0 && joint < node.skeleton.bones.length)
              weights.set(joint, (weights.get(joint) ?? 0) + w);
          }
          if (!weights.size) weights.set(0, 1);
          let slot = 0;
          const sum = Array.from(weights.values()).reduce((a, b) => a + b, 0);
          for (const [joint, w] of weights) {
            skinIndex.setComponent(vertex, slot, joint);
            skinWeight.setComponent(vertex, slot++, w / sum);
          }
          for (; slot < 4; slot++) {
            skinIndex.setComponent(vertex, slot, 0);
            skinWeight.setComponent(vertex, slot, 0);
          }
        }
      }
    }
    if (root === node && record.model.format === "zip" && node.geometry.morphAttributes.position) {
      // PMX full-mesh targets are large. Keep the captured expressions and archive the complete source.
      node.geometry.morphAttributes.position = node.geometry.morphAttributes.position.filter(
        (a: T.BufferAttribute) => entry.morphs?.[a.name],
      );
      node.updateMorphTargets();
    }
    node.material = Array.isArray(node.material)
      ? node.material.map(portable)
      : portable(node.material);
    if (node.morphTargetDictionary && node.morphTargetInfluences) {
      node.morphTargetInfluences.fill(0);
      for (const [name, weight] of Object.entries(entry.morphs ?? {})) {
        const index = node.morphTargetDictionary[name];
        if (index !== undefined) node.morphTargetInfluences[index] = weight;
      }
    }
  });
  // glTF positions skins using joints. Keep transforms on their skeleton hierarchy only.
  for (const mesh of skins) {
    const pivot = new T.Group();
    pivot.position.copy(mesh.position);
    pivot.quaternion.copy(mesh.quaternion);
    pivot.scale.copy(mesh.scale);
    mesh.parent!.add(pivot);
    for (const child of [...mesh.children]) pivot.add(child);
    mesh.removeFromParent();
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.setScalar(1);
    mesh.updateMatrix();
  }
  return [parent, ...skins];
}

/** Place the photo just beyond the posed geometry, including skinning and morphs. */
function photoDepth(scene: T.Scene, camera: T.PerspectiveCamera) {
  scene.updateMatrixWorld(true);
  const point = new T.Vector3();
  const modelView = new T.Matrix4();
  let back = camera.near;
  scene.traverseVisible((node) => {
    if (!(node instanceof T.Mesh)) return;
    modelView.multiplyMatrices(camera.matrixWorldInverse, node.matrixWorld);
    const count = node.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(modelView);
      if (Number.isFinite(point.z)) back = Math.max(back, -point.z);
    }
  });
  return Math.min(camera.far * 0.999, back * 1.05);
}

/** Export a camera-aligned reference plate and editable directional lights. */
async function makeScene(
  record: SceneRecord,
  model: ArrayBuffer | null,
  original: ArrayBuffer,
  binary: boolean,
) {
  const scene = new T.Scene();
  const root = model ? await readModel(model) : mannequin();
  try {
    scene.add(...restore(root, record));
    const { nodes, ...modelInfo } = record.model;
    scene.userData = { MikuMikuFrame: { ...record, model: modelInfo } };
    const data = record.camera;
    const camera = new T.PerspectiveCamera(data.fov, data.aspect, data.near, data.far);
    camera.name = "Capture Camera";
    new T.Matrix4()
      .fromArray(data.matrix)
      .decompose(camera.position, camera.quaternion, camera.scale);
    scene.add(camera);
    let index = 0;
    for (const item of record.lights) {
      if (item.type === "PointLight") {
        const point = new T.PointLight(0xffffff, item.intensity);
        point.name = item.name || "Point";
        point.color.fromArray(item.color);
        point.position.fromArray(item.position);
        scene.add(point);
        continue;
      }
      if (item.type !== "DirectionalLight") continue;
      const light = new T.DirectionalLight(0xffffff, item.intensity);
      const peak = Math.max(1, ...item.color);
      light.color.fromArray(item.color).multiplyScalar(1 / peak);
      light.intensity *= peak;
      light.name = item.name || (index++ ? "Rim" : "Key");
      light.position.fromArray(item.position);
      light.quaternion.setFromUnitVectors(
        new T.Vector3(0, 0, 1),
        light.position.clone().normalize(),
      );
      light.target.position.set(0, 0, -1);
      light.add(light.target);
      scene.add(light);
    }
    const bitmap = await createImageBitmap(new Blob([original]), { imageOrientation: "flipY" });
    const map = new T.Texture(bitmap);
    map.colorSpace = T.SRGBColorSpace;
    map.flipY = false;
    map.needsUpdate = true;
    const depth = photoDepth(scene, camera);
    const h = 2 * depth * Math.tan(T.MathUtils.degToRad(camera.fov / 2));
    const plate = new T.Mesh(
      new T.PlaneGeometry(h * camera.aspect, h),
      new T.MeshBasicMaterial({ map }),
    );
    if (record.input?.source === "placeholder") {
      plate.name = "Photo Placeholder";
      plate.material.name = "Replace Photo Here";
      map.name = "Photo Background";
    } else plate.name = "Original Photo";
    plate.position.z = -depth;
    camera.add(plate);
    scene.updateMatrixWorld(true);
    const exporter = new GLTFExporter();
    exporter.register((writer) => ({
      /** The first MMD joint is not necessarily an ancestor of every other joint. */
      afterParse() {
        for (const skin of writer.json.skins ?? []) delete skin.skeleton;
      },
    }));
    const output = await exporter.parseAsync(scene, {
      binary,
      trs: true,
      onlyVisible: false,
    });
    return output instanceof ArrayBuffer ? new Uint8Array(output) : strToU8(JSON.stringify(output));
  } finally {
    disposeModel(scene);
  }
}

/** Export a historical shot even if the active model has since been replaced. */
export async function exportShot(name: string, format: Output) {
  /** Request a record component using the same restricted local protocol as history. */
  async function part(key: string) {
    const result = await fetch(photoURL(name + "?part=" + key));
    if (!result.ok) throw Error(result.status === 404 ? "该照片没有拍摄记录" : "无法读取拍摄记录");
    return result;
  }
  /** Open an existing project first, generating the requested file only on the first request. */
  async function send(body?: Blob) {
    const result = await fetch(photoURL(name + "?part=" + format), { method: "POST", body });
    if (result.status === 422)
      throw Error("Blender 未能确认导入完成，请检查窗口中的导入错误或手动导入该文件");
    if (result.status === 409)
      throw Error(
        "无法打开 3D 场景，请检查系统的 " +
          (format === "open-gltf" ? ".gltf" : ".glb") +
          " 默认打开程序",
      );
    if (result.status === 404) throw Error("该照片没有对应的原片或场景记录");
    if (!result.ok) throw Error("操作失败，请检查保存位置和磁盘空间");
    return result.status;
  }
  if (format === "photo" || format === "raw") return (await send()) !== 204;
  if ((format.startsWith("open-") || format === "reveal") && (await send()) !== 202) return true;
  const record: SceneRecord = await (await part("scene")).json();
  let payload: Blob;
  const original = await (await part("original")).arrayBuffer();
  const model = record.model.asset ? await (await part("asset")).arrayBuffer() : null;
  const bytes = await makeScene(
    record,
    model,
    original,
    format !== "gltf" && format !== "open-gltf",
  );
  if (format === "zip") {
    const photo = await fetch(photoURL(name));
    if (!photo.ok) throw Error("无法读取合影");
    const files: Record<string, Uint8Array> = {
      "scene.glb": bytes,
      "scene.json": strToU8(JSON.stringify(record, null, 2)),
      [record.original]: new Uint8Array(original),
      [name]: new Uint8Array(await photo.arrayBuffer()),
    };
    if (record.model.asset && model) files[record.model.asset] = new Uint8Array(model);
    payload = new Blob([zipSync(files, { level: 0 })]);
  } else payload = new Blob([bytes]);
  return (await send(payload)) !== 204;
}
