import { roundAngle } from "./angles";
import { createGizmo } from "./gizmo";
import { ref, computed } from "vue";
import * as T from "three";

/** Edit a frozen pose in camera space without modifying the character skeleton. */
export function usePlacement(
  camera: T.PerspectiveCamera,
  anchor: T.Group,
  canvas: HTMLCanvasElement,
  turn: T.Group,
) {
  const mode = ref<"scan" | "edit" | "locked">("scan");
  const manual = ref(false),
    wall = ref(false),
    size = ref(100);
  const baseSize = 3;
  const scale = computed(() => (baseSize * size.value) / 100);
  const depthLimit = 200;
  const depth = ref(0);
  const offset = ref({ x: 0, y: 0 });
  const center = new T.Vector3();
  const world = new T.Vector3();
  let startZ = -1;
  /** Move along the view axis even when the Z handle points into the camera. */
  function setDepth(value: number) {
    if (mode.value !== "edit") return;
    depth.value = T.MathUtils.clamp(value, -depthLimit, depthLimit);
    const z = startZ * 2 ** (-depth.value / 100);
    anchor.position.z += z - turn.getWorldPosition(world).z;
  }
  const gizmo = createGizmo(camera, turn, canvas);
  const initialTransform = new T.Matrix4();
  /** Share the preview sole frame at placement time, keeping the editor grid in world units. */
  function initialGround() {
    const frame = initialTransform.clone().multiply(gizmo.floor);
    const position = new T.Vector3().setFromMatrixPosition(frame);
    return new T.Matrix4().extractRotation(frame).setPosition(position);
  }
  const origin = new T.Vector3();
  const start = new T.Vector3();
  const rotation = new T.Quaternion();
  const axes = ["x", "y", "z"] as const;
  const angles = ref({ x: 0, y: 0, z: 0 });
  const relative = new T.Quaternion();
  const euler = new T.Euler();
  /** Read canvas rotations relative to the original floor, wall or manual alignment. */
  function syncAngles() {
    relative.copy(rotation).invert().multiply(turn.quaternion);
    euler.setFromQuaternion(relative);
    for (const axis of axes) angles.value[axis] = T.MathUtils.radToDeg(euler[axis]);
  }
  /** Keep untouched axes at full precision and preserve the chosen Euler representation. */
  function setAngle(axis: (typeof axes)[number], degrees: number) {
    if (mode.value !== "edit") return;
    angles.value[axis] = roundAngle(degrees);
    for (const key of axes) euler[key] = T.MathUtils.degToRad(angles.value[key]);
    turn.quaternion.copy(rotation).multiply(relative.setFromEuler(euler));
  }
  let initialSize = 100;
  /** Report camera-plane displacement in hundredths of the normalized model height. */
  function syncOffset() {
    turn.getWorldPosition(world);
    offset.value.x = ((world.x - center.x) * 100) / baseSize;
    offset.value.y = ((world.y - center.y) * 100) / baseSize;
  }
  /** Move one camera-plane axis without disturbing marker alignment or depth. */
  function setOffset(axis: "x" | "y", value: number) {
    if (mode.value !== "edit") return;
    anchor.position[axis] += ((value - offset.value[axis]) * baseSize) / 100;
    offset.value[axis] = value;
  }
  /** Keep the feet on the detected plane while scanning. */
  function align() {
    turn.rotation.set(manual.value || wall.value ? 0 : Math.PI / 2, 0, 0);
    turn.position.set(0, scale.value / 2, 0).applyQuaternion(turn.quaternion);
    turn.scale.setScalar(scale.value);
  }
  /** Keep the overlay and output at the same scale across input methods. */
  function renderControls(active: boolean) {
    if (mode.value === "scan" && anchor.visible) {
      acquired = true;
      manual.value = false;
      align();
    }
    turn.scale.setScalar(scale.value);
    gizmo.draw(active && mode.value !== "scan", mode.value === "edit");
  }
  const points = new Map<number, T.Vector2>();
  let rotate = false;
  // Until the first detection, keep the previous transform intact for pause.
  let acquired = false;
  function scan() {
    points.clear();
    gizmo.cancel();
    acquired = false;
    mode.value = "scan";
    gizmo.draw(false);
    anchor.visible = false;
  }
  function pause() {
    if (mode.value !== "scan") return;
    anchor.visible = true;
    if (acquired) edit();
    else mode.value = "edit";
  }
  /** Keep the most recently rendered transform, or place a centered model without a marker. */
  function edit(withoutMarker = false) {
    if (withoutMarker) {
      manual.value = true;
      anchor.quaternion.identity();
      anchor.position.set(
        0,
        -scale.value / 2,
        -baseSize * camera.projectionMatrix.elements[5] * 0.68,
      );
      anchor.visible = true;
    }
    if (!anchor.visible) return;
    if (withoutMarker) align();
    depth.value = 0;
    startZ = turn.getWorldPosition(center).z;
    initialTransform.copy(turn.matrixWorld);
    syncOffset();
    initialSize = size.value;
    start.copy(turn.position);
    rotation.copy(turn.quaternion);
    syncAngles();
    origin.copy(anchor.position);
    mode.value = "edit";
  }
  /** Freeze input while preserving the current composition across unlocks. */
  function toggleLock() {
    points.clear();
    gizmo.cancel();
    mode.value = mode.value === "edit" ? "locked" : "edit";
  }
  /** Restore only the requested component, or the entire starting pose. */
  function reset(component: typeof gizmo.tool.value | "all" = "all") {
    if (mode.value === "scan" && component === "scale") {
      size.value = 100;
      return;
    }
    if (mode.value !== "edit") return;
    points.clear();
    gizmo.cancel();
    if (component === "all" || component === "translate") {
      anchor.position.copy(origin);
      turn.position.copy(start);
      syncOffset();
      depth.value = 0;
    }
    if (component === "all" || component === "rotate") {
      turn.quaternion.copy(rotation);
      syncAngles();
    }
    if (component === "all" || component === "scale") resize(initialSize);
  }
  /** Measure motion against the displayed image, excluding the letterbox. */
  function begin(e: PointerEvent) {
    if (mode.value !== "edit" || points.size >= 2 || ![0, 2].includes(e.button)) return;
    if (canvas.hasPointerCapture(e.pointerId) === false && e.isTrusted)
      canvas.setPointerCapture(e.pointerId);
    if (!points.size && gizmo.begin(e)) return;
    points.set(e.pointerId, new T.Vector2(e.clientX, e.clientY));
    rotate = e.button === 2;
  }
  /** Rotate around the model's own vertical axis. */
  function spin(degrees: number) {
    turn.rotateY(T.MathUtils.degToRad(degrees));
    syncAngles();
  }
  /** Use one uniform percentage for the inspector, gestures and gizmo. */
  function resize(percent: number) {
    if (Number.isFinite(percent))
      size.value = T.MathUtils.clamp(Math.round(percent * 10) / 10, 5, 500);
    turn.scale.setScalar(scale.value);
  }
  /** Mirror either viewport's transform handles into the shared placement fields. */
  function syncTransform(operation: string, axis: string | null) {
    if (operation === "rotate" && axis) syncAngles();
    else if (operation === "scale" && axis) {
      const value = axis.includes("X")
        ? turn.scale.x
        : axis.includes("Y")
          ? turn.scale.y
          : turn.scale.z;
      resize((value * 100) / baseSize);
    } else if (operation === "translate") {
      syncOffset();
      const ratio = turn.getWorldPosition(world).z / startZ;
      setDepth(-100 * Math.log2(Math.max(2 ** (-depthLimit / 100), ratio)));
    }
  }
  /** Translate at fixed camera depth, or apply the two-finger scale and angle delta. */
  function move(e: PointerEvent) {
    if (mode.value !== "edit") return;
    if (gizmo.move(e)) {
      syncTransform(gizmo.control.mode, gizmo.control.axis);
      return;
    }
    const before = points.get(e.pointerId);
    if (!before) return;
    const next = new T.Vector2(e.clientX, e.clientY);
    const other = [...points.values()].find((p) => p !== before);
    if (other) {
      const a = before.clone().sub(other),
        b = next.clone().sub(other);
      if (a.length() > 5 && b.length() > 5) {
        resize((size.value * b.length()) / a.length());
        spin(T.MathUtils.radToDeg(b.angle() - a.angle()));
      }
    } else if (rotate) spin((next.x - before.x) * 0.5);
    else {
      const pixels = Math.min(canvas.clientHeight, canvas.clientWidth / camera.aspect);
      const distance = -camera.worldToLocal(turn.getWorldPosition(world)).z;
      const unit = (2 * distance) / (camera.projectionMatrix.elements[5] * pixels);
      world.set(next.x - before.x, before.y - next.y, 0).applyQuaternion(camera.quaternion);
      anchor.position.addScaledVector(world, unit);
      syncTransform("translate", "XYZ");
    }
    points.set(e.pointerId, next);
  }
  /** Stop motion when the pointer leaves the gesture. */
  function end(e: PointerEvent) {
    gizmo.cancel(e.pointerId);
    points.delete(e.pointerId);
  }
  /** Apply wheel and trackpad zoom only during editing. */
  function wheel(e: WheelEvent) {
    if (mode.value !== "edit") return;
    e.preventDefault();
    resize(size.value * Math.exp(-T.MathUtils.clamp(e.deltaY, -150, 150) * 0.002));
  }
  canvas.onpointerdown = begin;
  canvas.onpointermove = move;
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = end;
  canvas.onwheel = wheel;
  canvas.oncontextmenu = (e) => e.preventDefault();
  function snapshot() {
    return {
      anchor: anchor.position.toArray(), position: turn.position.toArray(), rotation: turn.quaternion.toArray(),
      size: size.value, depth: depth.value, offset: { ...offset.value }, angles: { ...angles.value },
    };
  }
  function restore(state: ReturnType<typeof snapshot>) {
    anchor.position.fromArray(state.anchor);
    turn.position.fromArray(state.position);
    turn.quaternion.fromArray(state.rotation);
    resize(state.size);
    depth.value = state.depth;
    offset.value = { ...state.offset };
    angles.value = { ...state.angles };
    turn.updateWorldMatrix(true, true);
  }
  return {
    snapshot, restore, mode,
    manual,
    wall,
    size,
    depth,
    setDepth,
    depthLimit,
    offset,
    setOffset,
    syncTransform,
    axes,
    angles,
    setAngle,
    tool: gizmo.tool,
    showGround: gizmo.showGround,
    setGround: gizmo.setGround,
    initialGround,
    renderControls,
    disposeControls: gizmo.dispose,
    turn,
    scan,
    pause,
    edit,
    toggleLock,
    reset,
  };
}
