import { Euler, Vector3, type PerspectiveCamera } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

const keys = new Map([
  ["KeyW", "forward"], ["ArrowUp", "forward"],
  ["KeyS", "back"], ["ArrowDown", "back"],
  ["KeyA", "left"], ["ArrowLeft", "left"],
  ["KeyD", "right"], ["ArrowRight", "right"],
  ["KeyE", "up"], ["KeyQ", "down"],
]);

function keyCode(event: KeyboardEvent) {
  return event.code || (event.key.length === 1 ? "Key" + event.key.toUpperCase() : event.key);
}

export function editingField(target: EventTarget | null) {
  return target instanceof Element && !!target.closest(
    'input,textarea,select,[contenteditable],[role="textbox"],[role="slider"],[role="combobox"],[role="radiogroup"],.n-base-selection',
  );
}

export function menuOpen() {
  return Array.from(document.querySelectorAll(".n-dropdown-menu,.n-base-select-menu,.n-popover,.n-drawer"))
    .some(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
}

/** Translate the observer and its pivot together, leaving orbit distance and framing independent. */
export function observerKeys(view: PerspectiveCamera, orbit: OrbitControls, signal: AbortSignal) {
  const angles = new Euler(0, 0, 0, "YXZ");
  let sensitivity = 1;
  function start() {
    sensitivity = 1;
  }
  function look(e: PointerEvent) {
    const distance = orbit.getDistance();
    angles.setFromQuaternion(view.quaternion);
    angles.y -= e.movementX * 0.003;
    angles.x = Math.max(-1.57, Math.min(1.57, angles.x - e.movementY * 0.003));
    angles.z = 0;
    orbit.target.set(0, 0, -distance).applyEuler(angles).add(view.position);
    orbit.update();
  }
  function speed(delta: number) {
    sensitivity = Math.max(0.05, Math.min(20, sensitivity * Math.pow(1.25, -Math.sign(delta))));
  }
  const pressed = new Set<string>();
  let fast = false;
  let last = 0;
  const delta = new Vector3();
  function stop() {
    pressed.clear();
    fast = false;
  }
  function move(seconds: number) {
    const actions = new Set(Array.from(pressed, code => keys.get(code)));
    const active = (action: string) => Number(actions.has(action));
    delta.set(active("right") - active("left"), 0, active("back") - active("forward"))
      .applyQuaternion(view.quaternion);
    delta.y += active("up") - active("down");
    const speed = Math.max(0.17, orbit.getDistance() * 0.36) * sensitivity * (fast ? 3 : 1);
    delta.normalize().multiplyScalar(speed * seconds);
    view.position.add(delta);
    orbit.target.add(delta);
    orbit.update();
  }
  function down(event: KeyboardEvent) {
    if (event.key === "Shift") fast = true;
    const code = keyCode(event);
    if (!keys.has(code)) return false;
    if (!event.repeat && !pressed.has(code)) {
      const starting = !pressed.size;
      pressed.add(code);
      fast = event.shiftKey;
      if (starting) {
        last = performance.now();
        move(1 / 60);
      }
    }
    return true;
  }
  function tick() {
    if (!pressed.size) return;
    if (editingField(document.activeElement) || menuOpen()) return stop();
    const now = performance.now();
    move(Math.min((now - last) / 1000, 0.08));
    last = now;
  }
  window.addEventListener("keyup", event => {
    if (event.key === "Shift") fast = false;
    pressed.delete(keyCode(event));
  }, { signal });
  window.addEventListener("blur", stop, { signal });
  document.addEventListener("visibilitychange", stop, { signal });
  document.addEventListener("focusin", e => { if (editingField(e.target)) stop(); }, { signal });
  return { down, tick, stop, start, look, speed };
}
