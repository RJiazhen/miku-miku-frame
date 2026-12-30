import * as T from "three";
import { avatars } from "./models";
import { photoURL } from "./photos";

/** Record actual joint transforms and morph weights, including motion frames between keyframes. */
export function snapshotModel(root: T.Object3D, name: string) {
  const nodes: {
    index: number;
    name: string;
    matrix: number[];
    morphs?: Record<string, number>;
  }[] = [];
  let index = 0;
  root.traverse((node) => {
    const i = index++;
    if (!(node instanceof T.Bone || node instanceof T.Mesh || node === root)) return;
    const morphs: Record<string, number> = {};
    if (node instanceof T.Mesh && node.morphTargetDictionary) {
      for (const [key, id] of Object.entries(node.morphTargetDictionary)) {
        const value = node.morphTargetInfluences?.[id];
        if (value) morphs[key] = value;
      }
    }
    nodes.push({
      index: i,
      name: node.name,
      matrix: node.matrix.toArray(),
      morphs: Object.keys(morphs).length ? morphs : undefined,
    });
  });
  const format = avatars.has(root) ? "vrm" : root instanceof T.SkinnedMesh ? "zip" : "glb";
  return {
    name,
    format,
    asset: null as string | null,
    transform: root.parent!.matrixWorld.toArray(),
    nodes,
  };
}

/** Freeze lighting and projection as rendered, including the hemisphere absent from standard glTF. */
export function snapshotScene(
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  model: ReturnType<typeof snapshotModel>,
) {
  const lights = scene.children
    .filter((node): node is T.Light => node instanceof T.Light && node.visible)
    .map((light) => ({
      type: light.type,
      name: light.name,
      color: light.color.toArray(),
      intensity: light.intensity,
      position: light.position.toArray(),
      ground: light instanceof T.HemisphereLight ? light.groundColor.toArray() : undefined,
    }));
  return {
    version: 1,
    created: new Date().toISOString(),
    model,
    lights,
    camera: {
      matrix: camera.matrixWorld.toArray(),
      projection: camera.projectionMatrix.toArray(),
      aspect: camera.aspect,
      fov: camera.fov,
      near: camera.near,
      far: camera.far,
    },
  };
}
export type SceneRecord = ReturnType<typeof snapshotScene> & { original: string; photo: string; input?: { source: string } };

/** Archive once for each loaded model and reuse the resulting content id for later shots. */
export function modelArchive(url: string | null) {
  let asset: string | null = null;
  return async function archive(format: string) {
    if (!url || asset) return asset;
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok || response.status === 204) throw Error("模型源文件不可用");
    const saved = await fetch(photoURL("archive?format=" + format), {
      method: "POST",
      body: await response.blob(),
    });
    if (!saved.ok) throw Error("模型归档失败");
    asset = await saved.json();
    return asset;
  };
}
export type Capture = {
  scene: ReturnType<typeof snapshotScene> & { original?: string };
  archive: ReturnType<typeof modelArchive>;
  original?: HTMLCanvasElement;
};
