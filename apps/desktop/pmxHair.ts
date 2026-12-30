import { Bone, Group, Skeleton, SkinnedMesh } from "three";
import { MMDPhysics } from "three/addons/animation/MMDPhysics.js";
import ammoScript from "three/addons/libs/ammo.wasm.js?url&no-inline";
import ammoBinary from "three/addons/libs/ammo.wasm.wasm?url&no-inline";
import { reactive } from "vue";

type Body = {
  name: string; width: number; boneIndex: number; type: number; positionDamping: number; rotationDamping: number;
};
type Joint = { rigidBodyIndex1: number; rigidBodyIndex2: number };
type AmmoFactory = (options: { wasmBinary: ArrayBuffer }) => Promise<object>;
const host = window as Window & { Ammo?: AmmoFactory | object };
let loader: Promise<[AmmoFactory, ArrayBuffer]> | undefined;
const prepared = new WeakMap<SkinnedMesh, ReturnType<typeof createHair>>();

/** Load Three's local Bullet distribution only when the PMX includes hair joints. */
async function loadBullet() {
  const factory = new Promise<AmmoFactory>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = ammoScript;
    script.onload = () => resolve(host.Ammo as AmmoFactory);
    script.onerror = () => reject(Error("无法加载 PMX 物理引擎"));
    document.head.append(script);
  });
  return Promise.all([factory, fetch(ammoBinary).then(r => r.arrayBuffer())]);
}

/** The Three adapter looks up Ammo globally. Scope it to each synchronous physics call
 * so replacing a model also releases its entire WASM heap, including Bullet constraints. */
function withBullet<T>(module: object, run: () => T): T {
  const previous = host.Ammo;
  host.Ammo = module;
  try { return run(); } finally { host.Ammo = previous; }
}

export async function prepareHair(mesh: SkinnedMesh) {
  const data = mesh.geometry.userData.MMD;
  if (!data?.constraints?.length) return;
  const bodies: Body[] = [];
  const index = new Map<number, number>();
  const bones = mesh.skeleton.bones;
  for (const [i, body] of (data.rigidBodies as Body[]).entries()) {
    const bone = bones[body.boneIndex];
    if (!bone || (body.type && !/hair|髪|ツインテ|ポニテ|毛先|头发/i.test(body.name + bone.name))) continue;
    index.set(i, bodies.length);
    // The twin-tail mesh flares beyond the original capsule, especially near the hips.
    const twin = /^j_hair_twin_[lr]_\d+_wj$/.test(bone.name);
    const width = twin ? body.width * (/_00[23]_/.test(bone.name) ? 1.65 : 1.32) : body.width;
    bodies.push({ ...body, width });
  }
  const joints = (data.constraints as Joint[]).flatMap(joint => {
    const a = index.get(joint.rigidBodyIndex1), b = index.get(joint.rigidBodyIndex2);
    return a === undefined || b === undefined ? [] : [{ ...joint, rigidBodyIndex1: a, rigidBodyIndex2: b }];
  });
  if (!joints.length || !bodies.some(b => b.type)) return;
  // Do not let disconnected dynamic strands fall away from an unsupported rig.
  const anchored = new Set(bodies.flatMap((body, i) => body.type ? [] : [i]));
  let size;
  do {
    size = anchored.size;
    for (const { rigidBodyIndex1: a, rigidBodyIndex2: b } of joints) {
      if (anchored.has(a)) anchored.add(b);
      if (anchored.has(b)) anchored.add(a);
    }
  } while (anchored.size > size);
  if (anchored.size !== bodies.length) return;
  const [factory, wasmBinary] = await (loader ??= loadBullet());
  const module = await factory.call({}, { wasmBinary });
  prepared.set(mesh, withBullet(module, () => createHair(mesh, bodies, joints, module)));
}

/** Simulate at PMX rest scale. Never let AR tracking or the editor's transform
 * gizmo impart velocities to the model or change the size of its colliders. */
function createHair(mesh: SkinnedMesh, bodies: Body[], joints: Joint[], module: object) {
  const rig = new SkinnedMesh();
  const source = mesh.skeleton.bones;
  const copies = source.map(b => b.clone(false));
  const bindPose = copies.map(b => ({ p: b.position.clone(), q: b.quaternion.clone() }));
  const dynamic = new Set(bodies.filter(b => b.type).map(b => b.boneIndex));
  source.forEach((bone, i) => (copies[source.indexOf(bone.parent as Bone)] ?? rig).add(copies[i]));
  rig.skeleton = new Skeleton(copies);
  const physics = new MMDPhysics(rig, bodies, joints);
  const rest = [...dynamic].map(i => ({ i, q: source[i].quaternion.clone(), p: source[i].position.clone() }));
  // Reduce idle sway relative to the collision-resolved pose, never toward intersecting bind bones.
  const settled = rest.map(({ i, q, p }) => ({ i, q: q.clone(), p: p.clone() }));
  const zero = physics.manager.allocVector3();
  zero.setValue(0, 0, 0);
  const debug = new Group();
  debug.matrixAutoUpdate = false;
  let helper: ReturnType<typeof physics.createHelper> | undefined;
  let prior = "", last = 0, accumulated = 0;
  function restore() {
    for (const { i, q, p } of rest) {
      source[i].quaternion.copy(q);
      source[i].position.copy(p);
    }
    prior = "";
  }
  function step(time: number, pose: string, settings: Settings, live: boolean) {
    const key = [pose, settings.gravity, settings.revision].join("/");
    const reset = key !== prior;
    if (!reset && !live) { last = time; return; }
    if (reset) restore();
    const dt = 1 / 65;
    accumulated = reset ? 0 : accumulated + Math.min(0.06, Math.max(0, time - last) / 1000);
    last = time;
    if (!reset && accumulated < dt) return;
    for (let i = 0; i < source.length; i++) {
      if (!reset && dynamic.has(i)) continue;
      copies[i].position.copy(reset ? bindPose[i].p : source[i].position);
      copies[i].quaternion.copy(reset ? bindPose[i].q : source[i].quaternion);
    }
    rig.updateMatrixWorld(true);
    withBullet(module, () => {
      if (reset) {
        physics.reset();
        const gravity = physics.manager.allocVector3();
        gravity.setValue(0, -98 * settings.gravity, 0);
        physics.world.setGravity(gravity);
        physics.manager.freeVector3(gravity);
        for (const { body, params } of physics.bodies) {
          if (!params.type) continue;
          body.clearForces();
          body.setLinearVelocity(zero);
          body.setAngularVelocity(zero);
          body.setDamping(params.positionDamping, params.rotationDamping);
          body.activate();
        }
        // Sweep the body into the pose instead of spawning hair inside a limb.
        for (let i = 0; i < 20; i++) physics.update(dt);
        const moving = source.flatMap((b, i) => !dynamic.has(i) &&
          (!bindPose[i].q.equals(b.quaternion) || !bindPose[i].p.equals(b.position)) ? [i] : []);
        for (let frame = 1; frame <= 30; frame++) {
          const t = frame / 30;
          for (const i of moving) {
            copies[i].position.lerpVectors(bindPose[i].p, source[i].position, t);
            copies[i].quaternion.slerpQuaternions(bindPose[i].q, source[i].quaternion, t);
          }
          rig.updateMatrixWorld(true);
          physics.update(dt);
        }
        for (let i = 0; i < 45; i++) physics.update(dt);
        for (const { i, q, p } of settled) {
          q.copy(copies[i].quaternion);
          p.copy(copies[i].position);
        }
        prior = key;
      }
      while (accumulated >= dt) {
        physics.update(dt);
        accumulated -= dt;
      }
    });
    for (const { i, q, p } of settled) {
      source[i].quaternion.copy(q).slerp(copies[i].quaternion, settings.swing);
      source[i].position.copy(p).lerp(copies[i].position, settings.swing);
    }
  }
  return {
    restore, step,
    guide() {
      if (!helper) {
        helper = physics.createHelper();
        debug.add(helper);
      }
      debug.matrix.copy(mesh.matrixWorld);
      debug.matrixWorldNeedsUpdate = true;
      return debug;
    },
    dispose() {
      debug.removeFromParent();
      helper?.dispose();
      rig.skeleton.dispose();
      rig.geometry.dispose();
      rig.material.dispose();
      prepared.delete(mesh);
    },
  };
}

type Settings = { gravity: number; swing: number; revision: number };
export function useHair() {
  let hair: ReturnType<typeof createHair> | undefined;
  const settings = reactive({ available: false, enabled: true, gravity: 1, swing: 1, debug: false, revision: 0 });
  return {
    settings,
    bind(mesh?: SkinnedMesh) {
      hair?.dispose();
      hair = mesh && prepared.get(mesh);
      settings.available = !!hair;
      settings.debug = false;
    },
    update(time: number, pose: string, live: boolean) {
      if (!hair) return;
      if (!settings.enabled) hair.restore();
      else hair.step(time, pose, settings, live);
    },
    guide: () => settings.debug && settings.enabled ? hair?.guide() : undefined,
  };
}
