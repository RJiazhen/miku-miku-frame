import { MathUtils, Quaternion, Vector2, Vector3, type Object3D } from "three";
import type { Editor } from "./editorViewport";

type Operation = "translate" | "rotate" | "scale";
type Axis = "x" | "y" | "z";

/** Start from the exact authored transform on every move, so cancellation is lossless. */
export function keyboardTransform(editor: Editor, canvas: HTMLCanvasElement, signal: AbortSignal,
  refresh: () => void, enable: (active: boolean) => void) {
  const { placement, observer, transforming } = editor;
  const cursor = new Vector2();
  let seen = false;
  let previous = placement.tool.value;
  let axis: Axis | undefined;
  let apply: ((event: PointerEvent) => void) | undefined;
  let restore: (() => void) | undefined;
  function begin(op: Operation, object: Object3D) {
    if (transforming.value || editor.walking.value || !object.parent) return;
    const model = object === placement.turn;
    const original = placement.snapshot();
    const position = object.position.clone();
    const rotation = object.quaternion.clone();
    const scale = object.scale.x;
    const parent = object.parent;
    const center = object.getWorldPosition(new Vector3());
    const inverse = parent.getWorldQuaternion(new Quaternion()).invert();
    const rect = canvas.getBoundingClientRect();
    const screen = center.clone().project(observer);
    const pivot = new Vector2(rect.left + (1 + screen.x) * rect.width / 2, rect.top + (1 - screen.y) * rect.height / 2);
    const start = cursor.clone();
    if (!seen) start.copy(pivot).add(new Vector2(90, 0));
    const radius = start.clone().sub(pivot);
    const viewZ = observer.getWorldDirection(new Vector3()).negate();
    const distance = Math.abs(center.clone().sub(observer.position).dot(viewZ));
    const unit = 2 * distance * Math.tan(MathUtils.degToRad(observer.fov) / 2) / Math.max(rect.height, 1);
    axis = undefined;
    previous = placement.tool.value;
    transforming.value = op;
    placement.tool.value = op;
    enable(false);
    restore = () => {
      if (model) placement.restore(original);
      else object.position.copy(position);
    };
    apply = event => {
      const delta = cursor.clone().sub(start);
      const factor = event.shiftKey ? 0.1 : 1;
      const normal = axis ? new Vector3() : viewZ.clone();
      if (axis) normal[axis] = 1;
      if (op === "translate") {
        const world = new Vector3(delta.x, -delta.y, 0).applyQuaternion(observer.quaternion);
        if (axis) {
          const projection = 1 - normal.dot(viewZ) ** 2;
          const amount = projection < 0.01 ? -delta.y : world.dot(normal) / projection;
          world.copy(normal).multiplyScalar(amount);
        }
        object.position.copy(parent.worldToLocal(world.multiplyScalar(unit * factor).add(center)));
      } else if (op === "rotate") {
        const next = cursor.clone().sub(pivot);
        const angle = radius.length() < 5 ? delta.x * 0.01 : Math.atan2(next.cross(radius), next.dot(radius));
        object.quaternion.setFromAxisAngle(normal.applyQuaternion(inverse), angle * factor).multiply(rotation);
      } else {
        const ratio = radius.length() < 5 ? Math.exp(delta.x / 120) : cursor.distanceTo(pivot) / radius.length();
        object.scale.setScalar(scale * (1 + (ratio - 1) * factor));
      }
      if (model) placement.syncTransform(op, axis?.toUpperCase() ?? "XYZ");
      refresh();
    };
  }
  function finish(cancel: boolean) {
    if (!transforming.value) return;
    if (cancel) restore?.();
    placement.tool.value = previous;
    transforming.value = "";
    apply = restore = undefined;
    enable(true);
    refresh();
  }
  function key(event: KeyboardEvent) {
    if (event.key === "Escape") finish(true);
    else if (event.key === "Enter" || event.code === "NumpadEnter") finish(false);
    else if (transforming.value !== "scale" && /^[xyz]$/i.test(event.key)) {
      const key = event.key.toLowerCase() as Axis;
      axis = axis === key ? undefined : key;
    }
  }
  const capture = { signal, capture: true };
  canvas.addEventListener("pointermove", e => {
    seen = true;
    cursor.set(e.clientX, e.clientY);
    if (apply) {
      e.stopImmediatePropagation();
      apply(e);
    }
  }, capture);
  window.addEventListener("pointerdown", e => {
    if (transforming.value && e.target !== canvas) finish(true);
  }, capture);
  window.addEventListener("blur", () => finish(true), { signal });
  return { begin, finish, key };
}
