import * as T from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { ref } from "vue";
import { disposeModel } from "./models";

/** Keep editor handles on a transparent operator-only layer, outside the captured canvas. */
export function createGizmo(
  camera: T.PerspectiveCamera,
  target: T.Group,
  canvas: HTMLCanvasElement,
) {
  const tool = ref<"translate" | "rotate" | "scale">("translate");
  const control = new TransformControls(camera);
  const scene = new T.Scene();
  const showGround = ref(true);
  // Reuse the posed geometry without reparenting it or modifying the capture scene.
  const silhouette = new T.Scene();
  silhouette.matrixWorldAutoUpdate = false;
  silhouette.children.push(target);
  const mask = new T.MeshBasicMaterial({
    side: T.DoubleSide,
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    stencilWrite: true,
    stencilRef: 1,
    stencilZPass: T.ReplaceStencilOp,
  });
  silhouette.overrideMaterial = mask;
  const grid = new T.GridHelper(0.9, 10, 0x78f2d7, 0xbcebe8);
  grid.material.transparent = true;
  grid.material.opacity = 0.48;
  grid.material.depthWrite = false;
  grid.material.stencilWrite = true;
  grid.material.stencilFunc = T.EqualStencilFunc;
  grid.material.stencilRef = 0;
  grid.matrixAutoUpdate = false;
  const floor = new T.Matrix4().makeTranslation(0, -0.5, 0);
  const projection = new T.Matrix4();
  scene.add(grid, control.getHelper());
  control.setSize(0.85);
  let overlay: T.WebGLRenderer | undefined;
  let pointer: number | undefined;
  const matrix = new T.Matrix4();
  let dirty = true;
  /** Anchor the grid at the normalized sole height, centered between the feet. */
  function setGround(x: number, z: number) {
    floor.makeTranslation(x, -0.5, z);
    dirty = true;
  }
  /** Refresh the silhouette on every animated frame while the grid is visible. */
  function draw(active: boolean, editable = active) {
    if ((!active || !editable) && control.object) {
      cancel();
      control.detach();
      dirty = true;
    }
    if (!active || (!editable && !showGround.value)) {
      if (overlay?.domElement.isConnected) {
        overlay.domElement.hidden = true;
        overlay.domElement.remove();
      }
      return;
    }
    if (!overlay) {
      overlay = new T.WebGLRenderer({
        alpha: true,
        stencil: true,
        antialias: true,
        // The integration check reads the transparent overlay after the frame is presented.
        preserveDrawingBuffer: location.hash === "#verify",
      });
      overlay.autoClear = false;
      overlay.domElement.style.pointerEvents = "none";
      overlay.domElement.setAttribute("aria-hidden", "true");
    }
    if (!overlay.domElement.isConnected) {
      canvas.after(overlay.domElement);
      overlay.domElement.hidden = false;
      dirty = true;
    }
    if (editable && !control.object) {
      control.attach(target);
      dirty = true;
    }
    if (control.mode !== tool.value) {
      cancel();
      control.setMode(tool.value);
      dirty = true;
    }
    const width = Math.round(720 * camera.aspect);
    if (overlay.domElement.width !== width) {
      overlay.setSize(width, 720, false);
      dirty = true;
    }
    target.updateWorldMatrix(true, false);
    if (!showGround.value && !dirty && matrix.equals(target.matrixWorld) && projection.equals(camera.projectionMatrix)
        && grid.visible === showGround.value) return;
    projection.copy(camera.projectionMatrix);
    grid.visible = showGround.value;
    grid.matrix.multiplyMatrices(target.matrixWorld, floor);
    grid.matrixWorldNeedsUpdate = true;
    matrix.copy(target.matrixWorld);
    overlay.clear();
    if (grid.visible) {
      target.updateMatrixWorld(true);
      overlay.render(silhouette, camera);
    }
    overlay.render(scene, camera);
    dirty = false;
  }
  /** Convert pointer coordinates to the camera viewport, excluding any letterboxing. */
  function project(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const h = Math.min(rect.height, rect.width / camera.aspect);
    return {
      x: (2 * (e.clientX - rect.left) - rect.width) / (h * camera.aspect),
      y: (rect.height - 2 * (e.clientY - rect.top)) / h,
      button: e.button,
    };
  }
  /** Claim only primary drags that hit a visible handle. */
  function begin(e: PointerEvent) {
    if (pointer !== undefined) return true;
    if (!control.object || e.button !== 0) return false;
    const point = project(e);
    control.pointerHover(point);
    control.pointerDown(point);
    if (!control.dragging) return false;
    pointer = e.pointerId;
    dirty = true;
    return true;
  }
  /** Scale all axes equally even when the operator drags just one handle. */
  function move(e: PointerEvent) {
    if (!control.object) return false;
    const point = project(e);
    if (pointer === undefined) {
      const old = control.axis;
      control.pointerHover(point);
      if (old !== control.axis) dirty = true;
      return false;
    }
    if (pointer === e.pointerId) {
      control.pointerMove({ ...point, button: -1 });
      dirty = true;
    }
    return true;
  }
  /** End the active handle drag, including when locking or switching tools. */
  function cancel(id = pointer) {
    if (id !== pointer) return;
    control.pointerUp(null);
    pointer = undefined;
    dirty = true;
  }
  /** Release helper meshes and the separate editor context. */
  function dispose() {
    control.detach();
    mask.dispose();
    grid.dispose();
    disposeModel(scene);
    overlay?.dispose();
    overlay?.domElement.remove();
  }
  return { tool, control, showGround, floor, setGround, draw, begin, move, cancel, dispose };
}
