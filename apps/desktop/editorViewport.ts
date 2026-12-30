import { keyboardTransform } from "./keyboardTransform";
import { observerKeys, editingField } from "./observerKeys";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { Lamp } from "./lighting";
import type { useStudio } from "./studio";

export type Editor = ReturnType<typeof useStudio>["editor"];
export type Selection = "model" | "camera" | Lamp;

/** Build a separate operator viewport without adding helpers to the photographed scene. */
export function openViewport(
  editor: Editor,
  canvas: HTMLCanvasElement,
  select: (object: Selection) => void,
  refresh: () => void,
  menu: (event: MouseEvent, lamp: Lamp) => void,
) {
  const { camera, scene, placement, live, plate } = editor;
  const { turn, tool } = placement;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x30343a);
  renderer.autoClear = false;
  const view = editor.observer;
  const orbit = new OrbitControls(view, canvas);
  orbit.mouseButtons.LEFT = null;
  orbit.mouseButtons.MIDDLE = T.MOUSE.ROTATE;
  orbit.mouseButtons.RIGHT = null;
  orbit.minDistance = 0.1;
  orbit.maxDistance = 250;
  const helpers = new T.Scene();
  // The world grid stays fixed when the model moves, unlike the capture sole guide.
  const grid = new T.GridHelper(60, 120, 0x88909c, 0x535860);
  grid.matrixAutoUpdate = false;
  grid.matrix.copy(placement.initialGround());
  const handles = new TransformControls(view, canvas);
  handles.setSize(0.8);
  const body = new T.Mesh(new T.BoxGeometry(0.38, 0.26, 0.22),
    new T.MeshBasicMaterial({ color: 0x191c21 }));
  const lines = new T.BufferGeometry();
  const positions = new T.BufferAttribute(new Float32Array(16 * 3), 3);
  lines.setAttribute("position", positions);
  const frame = new T.LineSegments(lines, new T.LineBasicMaterial({ color: 0xffb45b }));
  frame.frustumCulled = false;
  body.add(frame);
  helpers.add(grid, body, handles.getHelper(), plate);
  plate.name = "相机画面";
  const subject = new T.Vector3();
  /** Project the live video behind the subject, aligned with the capture frustum. */
  function updatePlate() {
    const feed = scene.background;
    plate.visible = live.value && editor.showVideo.value && feed instanceof T.VideoTexture;
    if (!(feed instanceof T.VideoTexture)) {
      plate.material.map = null;
      return;
    }
    if (!plate.visible) return;
    if (plate.material.map !== feed) {
      plate.material.map = feed;
      plate.material.needsUpdate = true;
    }
    camera.worldToLocal(turn.getWorldPosition(subject));
    const distance = Math.max(1, -subject.z + turn.scale.x);
    const height = 2 * distance / camera.projectionMatrix.elements[5];
    plate.scale.set(height * camera.aspect, height, 1);
    plate.position.set(0, 0, -distance).applyQuaternion(camera.quaternion).add(camera.position);
    plate.quaternion.copy(camera.quaternion);
  }
  const iconGeometry = new T.OctahedronGeometry(0.105);
  const icons = new Map<Lamp, T.Mesh<T.OctahedronGeometry, T.MeshBasicMaterial>>();
  /** Keep selectable light markers in the helper pass only. */
  function updateLamps() {
    for (const [lamp, icon] of icons) {
      if (lamp.parent) continue;
      helpers.remove(icon);
      icon.material.dispose();
      icons.delete(lamp);
    }
    for (const lamp of [...editor.lighting.automatic, ...editor.lighting.lamps.value]) {
      let icon = icons.get(lamp);
      if (!icon) {
        icon = new T.Mesh(iconGeometry, new T.MeshBasicMaterial({ wireframe: true }));
        icon.name = lamp.name;
        icons.set(lamp, icon);
        helpers.add(icon);
      }
      icon.visible = lamp.visible;
      icon.material.color.setHex(lamp === selected ? 0xffad42 : 0xffedaa);
      icon.position.copy(lamp.position);
    }
  }
  let selected: Selection = "model";
  const ray = new T.Raycaster();
  const pointer = new T.Vector2();

  /** Recenter the orbit on the selection without moving the capture camera. */
  function focus() {
    const model = selected === "model";
    (typeof selected !== "string" ? selected : model ? turn : camera).getWorldPosition(orbit.target);
    const distance = model ? Math.max(2, turn.scale.x * 2.6) : 2.5;
    view.position.copy(orbit.target).addScaledVector(new T.Vector3(0.54, 0.34, 0.8), distance);
    orbit.update();
  }
  /** Align the observer with a Blender-style front, right or top view. */
  function align(axis: "front" | "right" | "top", reverse = false) {
    const distance = view.position.distanceTo(orbit.target);
    view.position.copy(orbit.target);
    view.position[axis === "front" ? "z" : axis === "right" ? "x" : "y"] += reverse ? -distance : distance;
    orbit.update();
  }
  /** Attach the handles to the selected object and prevent real camera edits. */
  function attach(selection: Selection) {
    selected = selection;
    frame.material.color.setHex(selected === "camera" ? 0xffad42 : 0xc3cbd5);
    if (typeof selected !== "string") {
      if (editor.lighting.settings.auto) {
        handles.detach();
        return;
      }
      tool.value = "translate";
      handles.setMode("translate");
      handles.attach(selected);
      return;
    }
    if (selected === "camera" || placement.mode.value !== "edit") {
      handles.detach();
      return;
    }
    handles.setMode(tool.value);
    handles.attach(turn);
  }
  /** Synchronize direct manipulations with the capture scene and its inspector. */
  function changed() {
    if (selected === "model") placement.syncTransform(handles.mode, handles.axis);
    refresh();
  }
  /** Share the same depth-ordered hit test for hover, selection and context menus. */
  function hitTest(event: MouseEvent): Selection | undefined {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(pointer, view);
    const hit = ray.intersectObjects([body, turn, ...Array.from(icons.values()).filter((icon) => icon.visible)], true)[0];
    if (!hit) return;
    for (const [lamp, icon] of icons) if (hit.object === icon) return lamp;
    return hit.object === body || hit.object === frame ? "camera" : "model";
  }
  /** Select visible objects only when the click did not start a handle drag. */
  function pick(event: MouseEvent) {
    const right = event.type === "contextmenu";
    if ((!right && event.button !== 0) || handles.dragging) return;
    const target = hitTest(event);
    if (!target) return;
    if (!right) select(target);
    else if (typeof target !== "string" && !editor.lighting.settings.auto) menu(event, target);
  }
  let hover: PointerEvent | undefined;
  /** Coalesce high-frequency mouse moves before raycasting the skinned model. */
  function queueHover(event: PointerEvent) {
    if (event.pointerType !== "touch") hover = event;
  }
  /** Give active handles precedence over selectable objects behind them. */
  function updateCursor() {
    if (!hover) return;
    const event = hover;
    hover = undefined;
    if (handles.dragging || (event.buttons && event.type !== "pointerup")) {
      canvas.style.cursor = "grabbing";
    } else if (handles.object && handles.axis) {
      canvas.style.cursor = handles.mode === "rotate" ? "grab" :
        handles.mode === "scale" ? "nwse-resize" : "move";
    } else {
      canvas.style.cursor = hitTest(event) ? "pointer" : "default";
    }
  }
  /** Clear pending hover when leaving the viewport or losing pointer capture. */
  function clearHover() {
    hover = undefined;
    canvas.style.cursor = "default";
  }
  clearHover();
  const hoverEvents = new AbortController();
  const transform = keyboardTransform(editor, canvas, hoverEvents.signal, refresh, enabled => {
    orbit.enabled = handles.enabled = enabled;
    canvas.style.cursor = enabled ? "default" : "move";
  });
  const navigation = observerKeys(view, orbit, hoverEvents.signal);
  const { walking } = editor;
  let suppressMenu = false;
  let consumedPointer: number | undefined;
  function walk(active: boolean) {
    if (active === walking.value || handles.dragging) return;
    walking.value = active;
    orbit.enabled = handles.enabled = !active;
    if (active) {
      canvas.focus({ preventScroll: true });
      navigation.start();
      canvas.style.cursor = "crosshair";
      if (navigator.userActivation.isActive) canvas.requestPointerLock?.()?.catch(() => {});
    } else {
      navigation.stop();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      clearHover();
    }
  }
  const capture = { capture: true, signal: hoverEvents.signal };
  canvas.addEventListener("pointermove", e => {
    if (!walking.value) return;
    e.stopImmediatePropagation();
    navigation.look(e);
  }, capture);
  // Chromium reports pinch as Ctrl+wheel. Let OrbitControls handle it and
  // discrete mouse ticks, reserving smooth pixel deltas for two-finger travel.
  const offset = new T.Vector3(), sphere = new T.Spherical();
  let smoothUntil = 0;
  canvas.addEventListener("wheel", e => {
    if (walking.value) {
      e.stopImmediatePropagation();
      e.preventDefault();
      navigation.speed(e.deltaY);
      return;
    }
    if (handles.dragging || editor.transforming.value) {
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return;
    const { deltaX: dx, deltaY: dy } = e;
    const tick = Math.abs((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0);
    const discrete = (tick > 0 && tick % 120 === 0) || Math.abs(dy) === 100;
    if (!dx && discrete && performance.now() > smoothUntil) return;
    smoothUntil = performance.now() + 160;
    e.stopImmediatePropagation();
    e.preventDefault();
    const height = Math.max(1, canvas.clientHeight);
    if (e.shiftKey) {
      const unit = 2 * orbit.getDistance() * Math.tan(T.MathUtils.degToRad(view.fov / 2)) / height;
      offset.set(dx, -dy, 0).applyQuaternion(view.quaternion).multiplyScalar(unit);
      orbit.target.add(offset);
      view.position.add(offset);
    } else {
      sphere.setFromVector3(offset.subVectors(view.position, orbit.target));
      sphere.theta += dx * Math.PI / height;
      sphere.phi = T.MathUtils.clamp(sphere.phi + dy * Math.PI / height, 0.001, Math.PI - 0.001);
      view.position.setFromSpherical(sphere).add(orbit.target);
    }
    orbit.update();
  }, { ...capture, passive: false });
  canvas.addEventListener("pointerdown", e => {
    suppressMenu = false;
    consumedPointer = editor.transforming.value || walking.value ? e.pointerId : undefined;
    if (editor.transforming.value) {
      e.stopImmediatePropagation();
      e.preventDefault();
      suppressMenu = e.button === 2;
      if (e.button !== 1) transform.finish(suppressMenu);
      return;
    }
    if (!walking.value) {
      if (e.button === 1) orbit.mouseButtons.MIDDLE = e.ctrlKey ? T.MOUSE.DOLLY : T.MOUSE.ROTATE;
      return;
    }
    e.stopImmediatePropagation();
    e.preventDefault();
    suppressMenu = e.button === 2;
    if (e.button !== 1) walk(false);
  }, capture);
  // Controls must only release pointers whose down event they received.
  canvas.addEventListener("pointerup", e => {
    if (e.pointerId !== consumedPointer) return;
    consumedPointer = undefined;
    e.stopImmediatePropagation();
  }, capture);
  canvas.addEventListener("contextmenu", e => {
    if (!suppressMenu) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    suppressMenu = false;
  }, capture);
  document.addEventListener("pointerlockchange", () => {
    if (walking.value && document.pointerLockElement !== canvas) walk(false);
    if (!walking.value && document.pointerLockElement === canvas) document.exitPointerLock();
  }, capture);
  window.addEventListener("blur", () => walk(false), capture);
  document.addEventListener("focusin", e => { if (editingField(e.target)) walk(false); }, capture);
  for (const type of ["pointermove", "pointerdown", "pointerup"] as const)
    canvas.addEventListener(type, queueHover, { signal: hoverEvents.signal });
  for (const type of ["pointerleave", "pointercancel"] as const)
    canvas.addEventListener(type, clearHover, { signal: hoverEvents.signal });
  ray.params.Line.threshold = 0.04;
  handles.addEventListener("objectChange", changed);
  canvas.addEventListener("pointerdown", pick);
  canvas.addEventListener("contextmenu", pick);
  /** Keep the capture frustum short so it never obscures the entire set. */
  function updateCamera() {
    body.position.copy(camera.position);
    body.quaternion.copy(camera.quaternion);
    const h = 0.75 / camera.projectionMatrix.elements[5];
    const w = h * camera.aspect;
    for (let i = 0; i < 4; i++) {
      const x = i === 0 || i === 3 ? -w : w;
      const y = i < 2 ? h : -h;
      positions.setXYZ(4 * i, 0, 0, 0);
      positions.setXYZ(4 * i + 1, x, y, -0.75);
      positions.setXYZ(4 * i + 2, x, y, -0.75);
      positions.setXYZ(4 * i + 3, i % 2 ? x : -x, i % 2 ? -y : y, -0.75);
    }
    positions.needsUpdate = true;
  }
  // MToon shares shader uniforms between renderers. Three binds view-space lights
  // only when compiling a program, so each view must retain its own references.
  const bindings = new Map<T.IUniform, unknown>();
  turn.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return;
    for (const material of [mesh.material].flat()) {
      if (!(material instanceof T.ShaderMaterial) || !material.lights) continue;
      for (const name of Object.keys(T.UniformsLib.lights)) {
        const uniform = material.uniforms[name];
        if (uniform) bindings.set(uniform, uniform.value);
      }
    }
  });
  /** Exchange the observer and capture light references without copying textures. */
  function swapLights() {
    for (const [uniform, value] of bindings) {
      bindings.set(uniform, uniform.value);
      uniform.value = value;
    }
  }
  /** Draw the shared model with a neutral background and depth-tested editor guides. */
  function render() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    if (canvas.width !== Math.floor(width * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(height * renderer.getPixelRatio())) {
      renderer.setSize(width, height, false);
      view.aspect = width / height;
      view.updateProjectionMatrix();
    }
    if (walking.value) navigation.tick();
    updateCamera();
    updatePlate();
    updateLamps();
    grid.visible = editor.showGrid.value;
    const background = scene.background;
    renderer.clear();
    try {
      swapLights();
      scene.background = null;
      renderer.render(scene, view);
    } finally {
      swapLights();
      scene.background = background;
    }
    const guide = editor.hair.guide();
    if (guide) helpers.add(guide);
    try { renderer.render(helpers, view); }
    finally { guide?.removeFromParent(); }
    updateCursor();
  }
  /** Release only editor-owned resources, preserving the model for capture. */
  function dispose() {
    walk(false);
    transform.finish(true);
    hoverEvents.abort();
    canvas.removeEventListener("pointerdown", pick);
    canvas.removeEventListener("contextmenu", pick);
    handles.removeEventListener("objectChange", changed);
    handles.detach();
    handles.disconnect();
    // In Three r169 only the helper is traversable, not the controls instance.
    handles.getHelper().traverse((child) => {
      if (child instanceof T.Mesh || child instanceof T.Line) {
        child.geometry.dispose();
        for (const material of [child.material].flat()) material.dispose();
      }
    });
    orbit.dispose();
    grid.dispose();
    plate.removeFromParent();
    plate.material.map = null;
    plate.material.dispose();
    plate.geometry.dispose();
    iconGeometry.dispose();
    for (const icon of icons.values()) icon.material.dispose();
    body.geometry.dispose();
    body.material.dispose();
    lines.dispose();
    frame.material.dispose();
    renderer.dispose();
  }
  /** Cancel a drag without losing the original selection. */
  function cancelDrag() {
    if (!handles.dragging) return;
    handles.reset();
    handles.pointerUp(null);
  }
  /** Restore an overview including the current model, camera and active lights. */
  function home() {
    navigation.stop();
    const bounds = new T.Box3().setFromObject(turn);
    bounds.expandByPoint(camera.position);
    for (const lamp of [...editor.lighting.automatic, ...editor.lighting.lamps.value])
      if (lamp.visible) bounds.expandByPoint(lamp.position);
    bounds.getCenter(orbit.target);
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const span = Math.max(1, bounds.getSize(new T.Vector3()).length());
    view.position.copy(orbit.target).addScaledVector(
      new T.Vector3(0.8, 0.3, 0.52).normalize(), span * Math.max(1.05, 1.35 / Math.max(0.5, aspect)),
    );
    orbit.update();
  }
  home();
  attach("model");
  render();
  return { render, focus, align, attach, cancelDrag, dispose, navigation, home, walk, transform };
}
