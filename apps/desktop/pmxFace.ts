import { Quaternion, Vector3, type SkinnedMesh, type Bone } from "three";
import { MMDParser } from "three/addons/libs/mmdparser.module.js";
import { expressions } from "./presets";

type Element = { index: number; position: number[]; rotation: number[] };
type Morph = { name: string; type: number; elements: Element[] };
const needed = new Set([
  "まばたき",
  "にっこり",
  "ワ",
  ...Object.values(expressions).flatMap(Object.keys),
]);
const tables = new WeakMap<SkinnedMesh, Map<string, Element[]>>();

/** Capture bone morphs in the same parse as MMDLoader, which only builds vertex targets. */
export class FaceParser extends MMDParser.Parser {
  private table = new Map<string, Element[]>();
  /** Prefer the first standard MMD entry when an extended pack repeats its name. */
  parsePmx(data: ArrayBuffer, rightHanded: boolean) {
    const pmx = super.parsePmx(data, rightHanded);
    const morphs: Morph[] = pmx.morphs;
    for (const m of morphs) {
      if (m.type === 2 && needed.has(m.name) && !this.table.has(m.name))
        this.table.set(m.name, m.elements);
    }
    // Avoid allocating a full copy of every vertex for every bone-only expression.
    if (morphs.every((m) => m.type === 2 || m.type === 8)) {
      pmx.morphs = [];
      pmx.metadata.morphCount = 0;
    }
    return pmx;
  }
  /** Keep only the selected controls after loading. */
  attach(mesh: SkinnedMesh) {
    tables.set(mesh, this.table);
  }
}

/** Apply local facial transforms relative to bind pose, never to the previous frame. */
export function bindFace(mesh: SkinnedMesh) {
  const rest = new Map<Bone, { position: Vector3; rotation: Quaternion }>();
  const tracks = new Map<string, Array<{ bone: Bone; delta: Vector3; rotation: Quaternion }>>();
  for (const [name, elements] of tables.get(mesh) ?? []) {
    const track = [];
    for (const e of elements) {
      const bone = mesh.skeleton.bones[e.index];
      if (!bone) continue;
      rest.set(bone, { position: bone.position.clone(), rotation: bone.quaternion.clone() });
      const [x, y, z, w] = e.rotation;
      // The PMX parser converts vertex offsets only. Mirror bone offsets across Z here.
      track.push({
        bone,
        delta: new Vector3(e.position[0], e.position[1], -e.position[2]),
        rotation: new Quaternion(-x, -y, z, w).normalize(),
      });
    }
    tracks.set(name, track);
  }
  const q = new Quaternion();
  /** Combine vertex and bone channels while keeping eyelids within their range. */
  return (face: string, t: number, moving: boolean) => {
    mesh.morphTargetInfluences?.fill(0);
    for (const [bone, base] of rest) {
      bone.position.copy(base.position);
      bone.quaternion.copy(base.rotation);
    }
    const blink =
      moving && face !== "开怀笑" && face !== "眨单眼"
        ? Math.max(0, 1 - Math.abs((t % 4.3) - 2.2) / 0.12)
        : 0;
    /** Drive one named control at an absolute weight. */
    function set(name: string, weight: number) {
      const id = mesh.morphTargetDictionary?.[name];
      if (id !== undefined) mesh.morphTargetInfluences![id] = weight;
      for (const { bone, delta, rotation } of tracks.get(name) ?? []) {
        bone.position.addScaledVector(delta, weight);
        bone.quaternion.multiply(q.identity().slerp(rotation, weight));
      }
    }
    for (const [name, value] of Object.entries(expressions[face])) {
      if (name === "口角上げ" && tracks.has("にっこり") && !tracks.has(name))
        set("にっこり", value * 0.55);
      else if (name === "わらい" && !tracks.has(name) && tracks.has("ワ")) set("ワ", value);
      else set(name, name === "びっくり" ? value * (1 - blink) : value);
    }
    if (blink) set("まばたき", blink);
  };
}
