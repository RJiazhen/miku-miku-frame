import { prepareHair } from "./pmxHair";
import { FaceParser } from "./pmxFace";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MMDLoader } from "three/addons/loaders/MMDLoader.js";
import { unzipSync } from "three/addons/libs/fflate.module.js";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";

export const avatars = new WeakMap<T.Object3D, VRM>();

/** Original low-poly calibration mannequin, one unit tall after normalization. */
export function mannequin() {
  const robot = new T.Group();
  const mint = new T.MeshStandardMaterial({ color: 0x48dac8 });
  const white = new T.MeshStandardMaterial({ color: 0xf6f4ff });
  const navy = new T.MeshStandardMaterial({ color: 0x23374d });
  /** Position a beveled limb or facial detail. */
  function part(
    material: T.Material,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    angle = 0,
  ) {
    const item = new T.Mesh(new T.CapsuleGeometry(r, h, 5, 14), material);
    item.position.set(x, y, z);
    item.rotation.z = angle;
    robot.add(item);
  }
  part(white, 0, 1.65, 0, 0.205, 0.055);
  part(navy, 0, 1.65, 0.111, 0.117, 0.12, Math.PI / 2);
  part(mint, 0, 1.11, 0, 0.22, 0.22);
  for (const side of [-1, 1]) {
    part(mint, side * 0.067, 1.66, 0.224, 0.018, 0.03);
    part(navy, side * 0.115, 0.5, 0, 0.09, 0.68);
    part(white, side * 0.115, 0.085, 0.054, 0.086, 0.035, Math.PI / 2);
    part(white, side * 0.345, 1.1, 0, 0.08, 0.46, side * 0.35);
    part(mint, side * 0.442, 0.84, 0, 0.088, 0.03);
  }
  return robot;
}

/** Decode large PNGs sequentially to bound the resident texture set for live sessions. */
async function compactTexture(bytes: Uint8Array) {
  if (bytes.length < 24) return bytes;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (header.getUint32(0) !== 0x89504e47) return bytes;
  const w = header.getUint32(16),
    h = header.getUint32(20);
  const ratio = 1536 / Math.max(w, h);
  if (ratio >= 1) return bytes;
  if (!w || !h || w * h > 67108864) throw Error("贴图尺寸超出限制");
  const width = Math.max(1, Math.round(w * ratio)),
    height = Math.max(1, Math.round(h * ratio));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }), {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: "high",
  });
  const surface = new OffscreenCanvas(width, height);
  try {
    surface.getContext("2d")!.drawImage(bitmap, 0, 0);
    const blob = await surface.convertToBlob();
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
    surface.width = surface.height = 1;
  }
}

/** MMDLoader stores 20% of textured PMX ambient as untextured emission.
 * Return that light to the albedo so black texels stay black at every exposure. */
function restoreTextureContrast(mesh: T.SkinnedMesh) {
  for (const material of [mesh.material].flat() as T.MeshToonMaterial[]) {
    if (!material.map || !material.emissive || !material.color) continue;
    const ambient = material.emissive.clone().multiplyScalar(5);
    material.color.add(ambient);
    const peak = Math.max(1, material.color.r, material.color.g, material.color.b);
    material.color.multiplyScalar(1 / peak);
    material.emissive.setRGB(0, 0, 0);
  }
}

/** Back the DIVA nose overlay with skin where it replaces the face surface. */
function backNoseTexture(mesh: T.SkinnedMesh) {
  if (!Array.isArray(mesh.material)) return;
  const materials = mesh.material as T.MeshToonMaterial[];
  const nose = materials.find((m) => m.name === "SX002Z_facenose_CH_CHARA")?.map;
  const face = materials.find((m) => m.name === "SX002IZ_face_CH_CHARA")?.map?.image;
  if (!nose?.image || !face) return;
  const canvas = document.createElement("canvas");
  canvas.width = nose.image.width;
  canvas.height = nose.image.height;
  const ctx = canvas.getContext("2d")!;
  // The adjacent skin UVs span u=0.46..0.54 and v=0.46..0.57 on this atlas.
  ctx.drawImage(
    face,
    face.width * 0.46,
    face.height * 0.46,
    face.width * 0.08,
    face.height * 0.11,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  ctx.drawImage(nose.image, 0, 0);
  nose.image = canvas;
  nose.needsUpdate = true;
}

/** Parse a trusted local ZIP entirely in memory. Never resolve model URLs on the network. */
export async function readModel(data: ArrayBuffer) {
  const manager = new T.LoadingManager();
  const bytes = new Uint8Array(data);
  if (new DataView(data).getUint32(0, true) === 0x46546c67) {
    manager.setURLModifier((url) => {
      if (!/^(blob:|data:)/.test(url)) throw Error("VRM / GLB 必须内嵌贴图");
      return url;
    });
    const loader = new GLTFLoader(manager);
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.parseAsync(data, "");
    const vrm: VRM | undefined = gltf.userData.vrm;
    if (vrm) {
      VRMUtils.rotateVRM0(vrm);
      vrm.scene.traverse((node) => {
        if (node instanceof T.SkinnedMesh) node.frustumCulled = false;
      });
      avatars.set(vrm.scene, vrm);
      return vrm.scene;
    }
    if (gltf.parser.json.extensions?.VRM || gltf.parser.json.extensions?.VRMC_vrm)
      throw Error("无法读取 VRM 人形骨骼");
    return gltf.scene;
  }
  let expanded = 0;
  const files = unzipSync(bytes, {
    /** Limit expanded data and ignore unrelated archive contents. */
    filter(entry) {
      if (
        !/\.(pmx|png|jpe?g|bmp|tga|spa|sph)$/i.test(entry.name) ||
        entry.name.startsWith("__MACOSX/")
      )
        return false;
      expanded += entry.originalSize;
      if (expanded > 256 * 1024 * 1024) throw Error("ZIP 解压后超过 256 MB");
      return true;
    },
  });
  const names = Object.keys(files);
  const model =
    names.find((n) => n.endsWith("v4cdan2.3.pmx")) ?? names.find((n) => /\.pmx$/i.test(n));
  if (!model) throw Error("ZIP 中没有 PMX 文件");
  for (const name of names)
    if (/\.png$/i.test(name)) files[name] = await compactTexture(files[name]);
  const paths = new Map(names.map((n) => [n.replaceAll("\\", "/").normalize().toLowerCase(), n]));
  // Older Windows archives store GBK bytes without a UTF-8 flag.
  const gbk = new TextDecoder("gb18030");
  for (const name of names) {
    if (!/^[\x00-\xff]+$/.test(name)) continue;
    const decoded = gbk
      .decode(Uint8Array.from(name, (c) => c.charCodeAt(0)))
      .replaceAll("\\", "/")
      .normalize()
      .toLowerCase();
    if (!paths.has(decoded)) paths.set(decoded, name);
  }
  const urls = new Map<string, string>();
  manager.setURLModifier((url) => {
    if (url.startsWith("data:")) return url;
    const name = paths.get(
      url.replaceAll("\\", "/").replace(/^\.\//, "").normalize().toLowerCase(),
    );
    if (!name) throw Error("缺少贴图 " + url);
    if (!urls.has(name)) urls.set(name, URL.createObjectURL(new Blob([files[name]])));
    return urls.get(name)!;
  });
  try {
    return await new Promise<T.SkinnedMesh>((resolve, reject) => {
      let mesh: T.SkinnedMesh;
      /** Wait for texture requests as well as the mesh. */
      manager.onLoad = () => {
        if (!mesh) return;
        try {
          restoreTextureContrast(mesh);
          backNoseTexture(mesh);
          prepareHair(mesh).catch(error => console.warn("PMX 头发物理不可用", error))
            .then(() => resolve(mesh));
        } catch (error) {
          reject(error);
        }
      };
      /** Do not replace the active model with a partially loaded archive. */
      manager.onError = () => reject(Error("贴图加载失败"));
      const loader = new MMDLoader(manager);
      const parser = new FaceParser();
      loader.parser = parser;
      loader.load(
        model,
        (m) => {
          parser.attach(m);
          mesh = m;
        },
        undefined,
        reject,
      );
    });
  } finally {
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
}

/** Release the previous scene's geometry and textures when changing models. */
export function disposeModel(root: T.Object3D) {
  const disposed = new Set<T.Texture>();
  root.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    node.geometry.dispose();
    if (node instanceof T.SkinnedMesh) node.skeleton.dispose();
    for (const mat of [node.material].flat()) {
      for (const texture of Object.values(mat)) {
        if (texture instanceof T.Texture && !disposed.has(texture)) {
          texture.dispose();
          if (texture.image instanceof ImageBitmap) texture.image.close();
          disposed.add(texture);
        }
      }
      mat.dispose();
    }
  });
}
