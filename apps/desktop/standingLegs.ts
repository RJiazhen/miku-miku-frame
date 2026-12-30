import { Quaternion, Vector3, type Object3D } from "three";
import type { VRM } from "@pixiv/three-vrm";

/** Solve the bundled standing poses in the normalized skeleton's local frame.
 * The pack uses roughly ten MMD units per leg. Keep each sole at its rest height.
 */
export function plantFeet(vrm: VRM, targets: Map<string, Vector3>) {
  const rig = vrm.humanoid;
  const hips = rig.getNormalizedBoneNode("hips")!;
  const rest = new Vector3().fromArray(rig.normalizedRestPose.hips!.position!);
  const forward = vrm.meta.metaVersion === "0" ? -1 : 1;
  const chains = (["left", "right"] as const).map((side) => ({
    upper: rig.getNormalizedBoneNode(`${side}UpperLeg`)!,
    lower: rig.getNormalizedBoneNode(`${side}LowerLeg`)!,
    foot: rig.getNormalizedBoneNode(`${side}Foot`)!,
    shift: targets.get(side === "left" ? "左足ＩＫ" : "右足ＩＫ")!,
  }));
  solveLegs(chains, hips.quaternion, hips.position, rest, forward);
}

type Chain = { upper: Object3D; lower: Object3D; foot: Object3D; shift: Vector3 };
const centers = new WeakMap<Object3D, Vector3>();

/** PMX rotates the lower body separately but translates the entire pose via the center. */
export function plantPmxFeet(bones: Map<string, Object3D>, targets: Map<string, Vector3>) {
  const center = bones.get("センター");
  const hips = bones.get("下半身");
  if (!center || !hips) return;
  const chains: Chain[] = [];
  for (const side of ["左", "右"]) {
    const upper = bones.get(side + "足");
    const lower = bones.get(side + "ひざ");
    const foot = bones.get(side + "足首");
    if (upper?.parent !== hips || lower?.parent !== upper || foot?.parent !== lower) return;
    chains.push({ upper, lower, foot, shift: targets.get(side + "足ＩＫ")! });
  }
  const offset = new Vector3();
  for (let node: Object3D | null = hips; node !== center; node = node.parent) {
    if (!node) return;
    offset.add(node.position);
  }
  if (!centers.has(center)) centers.set(center, center.position.clone());
  const rest = centers.get(center)!.clone().add(offset);
  const position = rest.clone();
  const rotation = center.quaternion.clone().multiply(hips.quaternion);
  solveLegs(chains, rotation, position, rest, 1);
  center.position.copy(position).sub(offset.applyQuaternion(center.quaternion));
}

/** Fit both two-bone chains to a common floor without changing bone lengths. */
function solveLegs(chains: Chain[], rotation: Quaternion, position: Vector3, rest: Vector3, forward: number) {
  const legs = chains.map(({ upper, lower, foot, shift }) => {
    const a = lower.position.length();
    const b = foot.position.length();
    const goal = upper.position.clone().add(lower.position).add(foot.position).add(rest);
    goal.x += forward * shift.x * (a + b) / 10;
    goal.z += forward * shift.z * (a + b) / 10;
    const socket = upper.position.clone().applyQuaternion(rotation);
    return { upper, lower, foot, a, b, goal, socket };
  });
  // Both legs must reach their targets without stretching either shin.
  position.copy(rest);
  for (const { socket, goal, a, b } of legs) {
    const x = goal.x - rest.x - socket.x;
    const z = goal.z - rest.z - socket.z;
    const reach = Math.sqrt(Math.max(0, (a + b) ** 2 - x * x - z * z));
    position.y = Math.min(position.y, goal.y + reach - socket.y);
  }
  for (const { upper, lower, foot, a, b, goal, socket } of legs) {
    const axis = goal.sub(position).sub(socket);
    const distance = axis.length();
    if (!distance || !a || !b) continue;
    axis.normalize();
    const thigh = rotation.clone().multiply(upper.quaternion);
    const bend = new Vector3(0, 0, forward).applyQuaternion(thigh).projectOnPlane(axis).normalize();
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    const knee = axis.clone().multiplyScalar(along)
      .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
    const shin = axis.multiplyScalar(distance).sub(knee);
    const correction = new Quaternion().setFromUnitVectors(
      lower.position.clone().normalize().applyQuaternion(thigh), knee.normalize(),
    );
    thigh.premultiply(correction);
    upper.quaternion.copy(rotation).invert().multiply(thigh);
    lower.quaternion.setFromUnitVectors(
      foot.position.clone().normalize(), shin.normalize().applyQuaternion(thigh.clone().invert()),
    );
    const leg = thigh.multiply(lower.quaternion);
    const heading = new Vector3(0, 0, 1).applyQuaternion(foot.quaternion).applyQuaternion(leg);
    foot.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(heading.x, heading.z))
      .premultiply(leg.invert());
  }
}
