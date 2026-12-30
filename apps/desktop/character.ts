import { useHair } from "./pmxHair";
import { bindFace } from "./pmxFace";
import type { VRM } from "@pixiv/three-vrm";
import { useMotions, applyMotion } from "./motions";
import { ref } from "vue";
import { MathUtils, SkinnedMesh, MeshToonMaterial } from "three";

import { poses, expressions, type Arm } from "./presets";
const needed = new Set(["まばたき", ...Object.values(expressions).flatMap(Object.keys)]);
const rad = MathUtils.degToRad;

const faces: Record<string, Record<string, number>> = {
  自然: {},
  微笑: { relaxed: 0.65 },
  开怀笑: { happy: 1, aa: 0.4 },
  眨单眼: { blinkLeft: 1, aa: 0.25 },
  惊讶: { surprised: 0.9, oh: 0.8 },
};

/** Drive normalized VRM bones from a T-pose and freeze transient motion for photos. */
function animateAvatar(vrm: VRM, pose: string, face: string, t: number, moving: boolean) {
  const rig = vrm.humanoid;
  const preset = poses[pose];
  for (const side of ["left", "right"] as const) {
    // VRM 0 faces -Z in local space, VRM 1 faces +Z.
    const forward = vrm.meta.metaVersion === "0" ? -1 : 1;
    const sign = (side === "left" ? 1 : -1) * forward;
    const [upper, elbow, wrist] = preset[side];
    rig
      .getNormalizedBoneNode(`${side}UpperArm`)!
      .rotation.set(0, -sign * forward * rad(8), sign * rad(upper - 36));
    rig
      .getNormalizedBoneNode(`${side}LowerArm`)!
      .rotation.set(0, -sign * forward * rad(10), sign * rad(elbow));
    rig.getNormalizedBoneNode(`${side}Hand`)!.rotation.z = sign * rad(wrist);
  }
  const sway = moving ? Math.sin(t * 1.18) : 0;
  rig.getNormalizedBoneNode("spine")!.rotation.x = moving ? rad(Math.sin(t * 1.75)) : 0;
  rig.getNormalizedBoneNode("head")!.rotation.set(0, rad(1.6 * sway), rad(preset.tilt + sway));
  rig.update();
  avatarFace(vrm, face, t, moving);
}
/** Keep facial expression controls independent of imported motion data. */
function avatarFace(vrm: VRM, face: string, t: number, moving: boolean) {
  const manager = vrm.expressionManager;
  if (!manager) return;
  manager.resetValues();
  for (const [name, weight] of Object.entries(faces[face])) manager.setValue(name, weight);
  if (moving && face !== "开怀笑" && face !== "眨单眼")
    manager.setValue("blink", Math.max(0, 1 - Math.abs((t % 4.3) - 2.2) / 0.12));
  manager.update();
}

/** Bind a normalized VRM or the supported PMX rig. */
export function useCharacter() {
  const pose = ref("自然站立"),
    expression = ref("微笑"),
    idle = ref(true),
    available = ref(false);
  const hair = useHair();
  const library = useMotions(pose);
  let active: ReturnType<typeof library.motions.get>;
  let frame = 0,
    lastTime = 0;
  let avatar: VRM | undefined;
  let mesh: SkinnedMesh | undefined;
  let bones = new Map<string, import("three").Bone>();
  let previous = "";
  let pmxFace: ReturnType<typeof bindFace> | undefined;
  const drivers: Array<() => void> = [];
  /** Mirror parallel PMX deformation chains without running a full IK solver. */
  function bindLimbs(model: SkinnedMesh) {
    const sources = new Set<import("three").Bone>();
    for (const side of ["左", "右"]) {
      for (const joint of ["腕", "ひじ", "手首"]) {
        const control = bones.get(side + joint)!;
        const deform = bones.get(side + "/" + joint + "D");
        // A sibling shares the control's local frame. Descendants already inherit rotation.
        if (
          !deform ||
          deform.parent !== control.parent ||
          deform.position.distanceToSquared(control.position) > 1e-8
        )
          continue;
        drivers.push(() => deform.quaternion.copy(control.quaternion));
        sources.add(deform);
        if (joint === "手首") sources.add(control);
      }
    }
    // MMDLoader orders grants by dependency. The toe mesh inherits the ankle D chain,
    // while parts of the shoe follow the control chain directly.
    for (const grant of model.geometry.userData.MMD?.grants ?? []) {
      const source = model.skeleton.bones[grant.parentIndex];
      const target = model.skeleton.bones[grant.index];
      if (!source || !target || !grant.affectRotation || target.parent === source) continue;
      const leg = /^[左右](足|ひざ|足首)$/.test(source.name) && target.name === source.name + "D";
      // Fractional grants blend the knee and elbow creases and sleeve cuffs.
      if (leg) sources.add(target);
      else if (!sources.has(source) || grant.ratio <= 0 || grant.ratio >= 1) continue;
      const rest = target.quaternion.clone();
      drivers.push(() => target.quaternion.copy(rest).slerp(source.quaternion, grant.ratio));
    }
  }
  /** Switch the active rig. Keep unused full-mesh morph buffers off the GPU. */
  function bind(model?: SkinnedMesh, vrm?: VRM) {
    hair.bind(model);
    drivers.length = 0;
    pmxFace = undefined;
    avatar = vrm;
    mesh = model;
    previous = "";
    active = undefined;
    available.value = !!avatar;
    bones = new Map(model?.skeleton.bones.map((b) => [b.name, b]));
    if (!mesh) return;
    const required = [
      "上半身2",
      "頭",
      ...["左", "右"].flatMap((side) => ["腕", "ひじ", "手首"].map((joint) => side + joint)),
    ];
    if (!required.every((n) => bones.has(n))) {
      mesh = undefined;
      return;
    }
    bindLimbs(mesh);
    pmxFace = bindFace(mesh);
    available.value = true;
    const attributes = mesh.geometry.morphAttributes;
    if (attributes.position)
      attributes.position = attributes.position.filter((attr) => needed.has(attr.name));
    if (!attributes.position?.length) delete attributes.position;
    mesh.updateMorphTargets();
    for (const material of [mesh.material].flat() as MeshToonMaterial[]) {
      if (material.map) material.map.anisotropy = 4;
      // Preserve cutout edges on the hair and costume during depth testing.
      if (material.transparent && material.opacity === 1) material.alphaTest = 0.035;
    }
  }
  /** Mirror the three arm joints. A slight forward bend keeps the sleeve clear of the torso. */
  function arm(side: string, sign: number, [upper, elbow, wrist]: Arm) {
    bones.get(side + "腕")!.rotation.set(rad(-7), 0, sign * rad(upper));
    bones.get(side + "ひじ")!.rotation.set(0, -sign * rad(8), sign * rad(elbow));
    // The picnic PMX weights sleeves to parallel W chains normally driven by IK.
    for (const joint of ["腕", "ひじ"]) {
      const primary = bones.get(side + joint)!;
      bones.get(side + joint + "W")?.quaternion.copy(primary.quaternion);
    }
    bones.get(side + "手首")!.rotation.z = sign * rad(wrist);
  }
  /** During countdown reset transient breathing and blinks to the exact selected pose. */
  function animate(time: number, preview: boolean) {
    const moving = idle.value && preview;
    const key = pose.value + expression.value + moving;
    const motion = library.motions.get(pose.value);
    if (active !== motion) {
      avatar?.humanoid.resetNormalizedPose();
      mesh?.skeleton.pose();
      previous = "";
      active = motion;
      frame = 0;
      lastTime = time;
    }
    if (motion && (avatar || mesh)) {
      if (motion.duration && moving)
        frame = (frame + Math.min(time - lastTime, 100) * 0.03) % (motion.duration + 1);
      lastTime = time;
      if (!moving && previous === key) return;
      applyMotion(motion, frame, avatar, bones);
      const breath = moving ? rad(Math.sin(time * 0.00175) * 0.8) : 0;
      if (avatar) {
        avatar.humanoid.getNormalizedBoneNode("spine")!.rotation.x += breath;
        avatar.humanoid.update();
        avatarFace(avatar, expression.value, time / 1000, moving);
      } else {
        for (const drive of drivers) drive();
        bones.get("上半身2")!.rotation.x += breath;
        pmxFace!(expression.value, time / 1000, moving);
      }
      previous = key;
      return;
    }
    if (avatar) {
      if (moving || key !== previous)
        animateAvatar(avatar, pose.value, expression.value, time / 1000, moving);
      previous = key;
      return;
    }
    if (!mesh) return;
    if (key !== previous) {
      const preset = poses[pose.value];
      arm("左", 1, preset.left);
      arm("右", -1, preset.right);
      for (const drive of drivers) drive();
      previous = key;
    } else if (!moving) return;
    const seconds = time / 1000;
    const breath = moving ? Math.sin(seconds * 1.75) : 0;
    const sway = moving ? Math.sin(seconds * 1.18) : 0;
    bones.get("上半身2")!.rotation.set(rad(0.9 * breath), 0, rad(0.9 * sway));
    bones
      .get("頭")!
      .rotation.set(rad(-0.6 * breath), rad(1.6 * sway), rad(poses[pose.value].tilt + 0.65 * sway));
    pmxFace!(expression.value, seconds, moving);
  }
  /** Return the exact sampled VMD frame at shutter time. */
  function motionFrame() {
    return active ? frame : null;
  }
  function update(time: number, preview: boolean) {
    animate(time, preview);
    hair.update(time, pose.value, preview && idle.value);
  }
  return { pose, expression, idle, available, bind, update, library, motionFrame, hair };
}
