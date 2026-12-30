import { Euler, Matrix4, Quaternion, Vector3, type SkinnedMesh } from "three";
import type { useCharacter } from "./character";

/** Measure deformed twin-tail vertices inside the PMX torso, arm and leg capsules. */
export function verifyHair(mesh: SkinnedMesh, character: ReturnType<typeof useCharacter>) {
  const { settings } = character.hair;
  if (!settings.available) throw Error("Missing PMX hair physics");
  const bones = mesh.skeleton.bones;
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const vertices = [];
  for (let i = 0; i < skinIndex.count; i++) {
    for (let k = 0; k < 4; k++) {
      if (skinWeight.getComponent(i, k) > 0.4 && bones[skinIndex.getComponent(i, k)].name.includes("hair_twin")) {
        vertices.push(i);
        break;
      }
    }
  }
  if (!vertices.length) throw Error("No weighted hair vertices");
  const capsules = mesh.geometry.userData.MMD.rigidBodies
    .filter((b: any) => !b.type && b.shapeType === 2 && b.groupIndex !== 1)
    .map((b: any) => ({
      bone: bones[b.boneIndex], half: b.height / 2, radius: b.width,
      offset: new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(new Euler(...b.rotation)))
        .setPosition(new Vector3(...b.position)),
      inverse: new Matrix4(),
    }));
  function overlap() {
    mesh.updateWorldMatrix(true, true);
    mesh.updateMatrixWorld(true);
    const local = mesh.matrixWorld.clone().invert();
    for (const c of capsules) c.inverse.multiplyMatrices(local, c.bone.matrixWorld).multiply(c.offset).invert();
    const p = new Vector3(), q = new Vector3();
    let count = 0;
    for (const i of vertices) {
      mesh.getVertexPosition(i, p);
      if (!Number.isFinite(p.lengthSq())) throw Error("Nonfinite hair vertex");
      for (const c of capsules) {
        q.copy(p).applyMatrix4(c.inverse);
        q.y = Math.max(0, Math.abs(q.y) - c.half);
        if (q.lengthSq() < c.radius ** 2) { count++; break; }
      }
    }
    return count;
  }
  const saved = character.pose.value;
  const idle = character.idle.value;
  character.idle.value = true;
  let before = 0, after = 0, moving = 0, poses = 0;
  for (const pose of character.library.names.value.filter(name => name.startsWith("站姿 "))) {
    character.pose.value = pose;
    settings.enabled = false;
    character.update(0, false);
    const raw = overlap();
    settings.enabled = true;
    character.update(0, false);
    const settled = overlap();
    poses++;
    const tip = mesh.getObjectByName("j_hair_twin_l_005_wj")!;
    const still = tip.quaternion.clone();
    let sway = 0;
    for (let frame = 1; frame <= 60; frame++) {
      character.update(frame * 33, true);
      if (frame % 15 === 0) sway += overlap();
    }
    moving += sway;
    if (tip.quaternion.equals(still)) throw Error("Hair did not move");
    character.update(2000, false);
    const frozen = tip.quaternion.clone();
    character.update(2200, false);
    if (!tip.quaternion.equals(frozen)) throw Error("Hair changed during exposure");
    console.log("PMX overlap", pose, raw, settled, sway);
    before += raw;
    after += settled;
  }
  character.idle.value = idle;
  character.pose.value = saved;
  character.update(0, false);
  console.log("PMX hair vertices", vertices.length, "overlap", before, after, moving);
  if (poses !== 20 || !before || after > 0 || moving > 0) throw Error("PMX hair collision regression");
}
