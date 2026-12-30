import { plantFeet, plantPmxFeet } from "./standingLegs";
import { ref, type Ref } from "vue";
import { Quaternion, Vector3, type Object3D } from "three";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import { MMDParser } from "three/addons/libs/mmdparser.module.js";

const joints = new Map<string, string>([
  ["上半身", "spine"],
  ["上半身2", "chest"],
  ["首", "neck"],
  ["頭", "head"],
  ["下半身", "hips"],
]);
for (const [prefix, side] of [
  ["左", "left"],
  ["右", "right"],
]) {
  for (const [jp, en] of Object.entries({
    肩: "Shoulder",
    腕: "UpperArm",
    ひじ: "LowerArm",
    手首: "Hand",
    足: "UpperLeg",
    ひざ: "LowerLeg",
    足首: "Foot",
    つま先: "Toes",
  }))
    joints.set(prefix + jp, side + en);
  for (const [jp, en] of Object.entries({
    親指: "Thumb",
    人指: "Index",
    中指: "Middle",
    薬指: "Ring",
    小指: "Little",
  })) {
    const thumb = jp === "親指";
    const segments = thumb
      ? ["Metacarpal", "Proximal", "Distal"]
      : ["Proximal", "Intermediate", "Distal"];
    segments.forEach((segment, i) =>
      joints.set(prefix + jp + "０１２３"[i + (thumb ? 0 : 1)], side + en + segment),
    );
  }
}
type Key = { frame: number; q: Quaternion };
type Motion = { tracks: Map<string, Key[]>; duration: number; feet?: Map<string, Vector3> };
const decoder = new TextDecoder("shift-jis");

/** Read only skeletal tracks so face controls and the operator's placement remain independent. */
function decode(data: ArrayBuffer, name: string, standing = false): Motion {
  const feet = new Map<string, Vector3>();
  const tracks = new Map<string, Key[]>();
  let duration = 0;
  /** Reject invalid quaternion data before it can reach the scene. */
  function add(bone: string, frame: number, q: Quaternion) {
    if (!joints.has(bone) && bone !== "センター") return;
    if (!Number.isFinite(q.lengthSq()) || !q.lengthSq()) throw Error("骨骼旋转无效");
    if (!tracks.has(bone)) tracks.set(bone, []);
    tracks.get(bone)!.push({ frame, q: q.normalize() });
    duration = Math.max(duration, frame);
  }
  if (/\.vpd$/i.test(name)) {
    const utf = new TextDecoder().decode(data);
    const vpd = new MMDParser.Parser().parseVpd(
      utf.includes("�") ? decoder.decode(data) : utf,
      true,
    );
    for (const bone of vpd.bones) add(bone.name, 0, new Quaternion().fromArray(bone.quaternion));
  } else {
    const view = new DataView(data);
    if (
      data.byteLength < 54 ||
      decoder.decode(new Uint8Array(data, 0, 25)) !== "Vocaloid Motion Data 0002"
    )
      throw Error("需要 VMD 2 格式");
    const count = view.getUint32(50, true);
    if (54 + count * 111 > data.byteLength) throw Error("动作文件不完整");
    for (let i = 0; i < count; i++) {
      const p = 54 + i * 111;
      const bone = decoder.decode(new Uint8Array(data, p, 15)).split("\0")[0];
      if (standing && (bone === "左足ＩＫ" || bone === "右足ＩＫ")) {
        feet.set(bone, new Vector3(view.getFloat32(p + 19, true), 0, -view.getFloat32(p + 27, true)));
      }
      const q = new Quaternion(
        -view.getFloat32(p + 31, true),
        -view.getFloat32(p + 35, true),
        view.getFloat32(p + 39, true),
        view.getFloat32(p + 43, true),
      );
      add(bone, view.getUint32(p + 15, true), q);
    }
  }
  if (!tracks.size) throw Error("没有支持的人形骨骼");
  for (const keys of tracks.values()) keys.sort((a, b) => a.frame - b.frame);
  return { tracks, duration, feet: feet.size === 2 ? feet : undefined };
}

const z = new Vector3(0, 0, 1);
/** Retarget MMD A-pose local axes to the normalized VRM T-pose. */
function orient(q: Quaternion, name: string, vrm: VRM) {
  const arm = name.slice(1);
  if (/^(腕|ひじ|手首|.*指.)$/.test(arm)) {
    const rest = new Quaternion().setFromAxisAngle(z, ((name[0] === "左" ? -1 : 1) * Math.PI) / 5);
    q.multiply(rest);
    if (arm !== "腕") q.premultiply(rest.invert());
  }
  if (vrm.meta.metaVersion === "0") {
    q.x = -q.x;
    q.z = -q.z;
  }
}

/** Apply absolute rotations at MMD's 30 fps without accumulating idle offsets. */
export function applyMotion(
  motion: Motion,
  frame: number,
  vrm: VRM | undefined,
  bones: Map<string, Object3D>,
) {
  /** Interpolate a single track, defaulting missing bones to rest. */
  function sample(name: string, q: Quaternion) {
    const keys = motion.tracks.get(name);
    q.identity();
    if (keys) {
      let lo = 0,
        hi = keys.length;
      while (lo < hi) {
        const m = (lo + hi) >>> 1;
        if (keys[m].frame <= frame) lo = m + 1;
        else hi = m;
      }
      const a = keys[Math.max(0, lo - 1)],
        b = keys[lo];
      q.copy(a.q);
      if (b && b.frame > a.frame) q.slerp(b.q, (frame - a.frame) / (b.frame - a.frame));
    }
  }
  for (const [name, human] of joints) {
    const node = vrm
      ? vrm.humanoid.getNormalizedBoneNode(human as VRMHumanBoneName)
      : bones.get(name);
    if (!node) continue;
    const q = node.quaternion;
    sample(name, q);
    if (vrm) orient(q, name, vrm);
    else bones.get(name + "W")?.quaternion.copy(q);
  }
  // MMD upper and lower body are siblings. VRM spine inherits the hip rotation.
  if (vrm) {
    const hips = vrm.humanoid.getNormalizedBoneNode("hips")!.quaternion;
    const spine = vrm.humanoid.getNormalizedBoneNode("spine")!.quaternion;
    spine.premultiply(hips.clone().invert());
    const center = new Quaternion();
    sample("センター", center);
    orient(center, "センター", vrm);
    hips.premultiply(center);
    if (motion.feet) plantFeet(vrm, motion.feet);
  } else {
    const center = bones.get("センター");
    if (center) sample("センター", center.quaternion);
    if (motion.feet) plantPmxFeet(bones, motion.feet);
  }
}

/** Keep imported motions in local application storage, separate from bundled assets. */
function openLibrary() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(location.hash === "#verify" ? "verify-motions" : "motions", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Load the standing pack and let operators register their own local motion files. */
export function useMotions(pose: Ref<string>) {
  const motions = new Map<string, Motion>();
  const names = ref<string[]>([]);
  const message = ref("");
  const bundled = import.meta.glob("./standing/*.vmd", {
    eager: true,
    query: "?url",
    import: "default",
  }) as Record<string, string>;
  const database = openLibrary();
  /** Decode bundled files in filename order before restoring the user library. */
  async function load() {
    const entries = await Promise.all(
      Object.entries(bundled)
        .sort()
        .map(async ([path, url]) => {
          const data = await (await fetch(url)).arrayBuffer();
          return ["站姿 " + path.match(/立(\d+)/)![1], decode(data, path, true)] as const;
        }),
    );
    for (const [name, motion] of entries) motions.set(name, motion);
    names.value = [...motions.keys()];
    const db = await database;
    const cursor = db.transaction("files").objectStore("files").openCursor();
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (!item) return;
      const key = String(item.key);
      try {
        motions.set(key, decode(item.value, key));
        names.value = [...motions.keys()];
      } catch {
        message.value = "无法恢复 " + key;
      }
      item.continue();
    };
  }
  void load().catch(() => {
    message.value = "无法载入动作库";
  });
  /** Persist each valid file before offering it as a selectable motion. */
  async function importFiles(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = "";
    message.value = "";
    for (const file of files) {
      try {
        if (file.size > 16 * 1024 * 1024) throw Error("文件超过 16 MiB");
        const data = await file.arrayBuffer();
        const motion = decode(data, file.name);
        const key = "自定义 · " + file.name;
        const db = await database;
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("files", "readwrite");
          tx.objectStore("files").put(data, key);
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
        motions.set(key, motion);
        names.value = [...motions.keys()];
        pose.value = key;
      } catch (error) {
        message.value = file.name + " · " + String(error);
      }
    }
  }
  return { motions, names, message, importFiles };
}
