import { ref, watch, onUnmounted, type Ref } from "vue";
import type { Editor } from "./editorViewport";

/** Store authored values only. Tracking, orbit, simulated hair and automatic lights
 * change every frame and must never create undo entries. */
export function useEditorHistory(editor: Editor, revision: Ref<number>, refresh: () => void) {
  const { placement, lighting, optics, color, character, camera, vertical, live } = editor;
  const { pose, expression, idle } = character;
  const hair = character.hair.settings;
  function snapshot() {
    revision.value;
    editor.transforming.value;
    return {
      transform: placement.snapshot(),
      lights: lighting.snapshot(),
      lens: { manual: optics.manual, width: optics.width, auto: optics.auto },
      vertical: vertical.value, color: { ...color },
      pose: pose.value, expression: expression.value, idle: idle.value,
      hair: { enabled: hair.enabled, swing: hair.swing, gravity: hair.gravity },
    };
  }
  type State = ReturnType<typeof snapshot>;
  const past: State[] = [], future: State[] = [];
  const canUndo = ref(false), canRedo = ref(false);
  let current = snapshot();
  let dragging = false, wheel: EventTarget | null = null, lastWheel = 0;
  function buttons() {
    canUndo.value = !!past.length;
    canRedo.value = !!future.length;
  }
  function record() {
    if (dragging || editor.transforming.value) return;
    const next = snapshot();
    if (JSON.stringify(current) === JSON.stringify(next)) return;
    if (!wheel || performance.now() - lastWheel > 350) {
      past.push(current);
      if (past.length > 100) past.shift();
    }
    if (wheel) lastWheel = performance.now();
    current = next;
    future.length = 0;
    buttons();
  }
  function step(redo: boolean) {
    if (dragging || editor.transforming.value) return;
    wheel = null;
    record();
    const state = (redo ? future : past).pop();
    if (!state) return;
    (redo ? past : future).push(current);
    placement.restore(state.transform);
    lighting.restore(state.lights);
    Object.assign(optics, state.lens);
    if (!live.value) {
      vertical.value = camera.fov = state.vertical;
      camera.updateProjectionMatrix();
    }
    Object.assign(color, state.color);
    pose.value = state.pose;
    expression.value = state.expression;
    idle.value = state.idle;
    Object.assign(hair, state.hair);
    refresh();
    current = snapshot();
    buttons();
  }
  function clear() {
    past.length = future.length = 0;
    current = snapshot();
    buttons();
  }
  watch([live, editor.modelVersion], clear, { flush: "post" });
  watch(snapshot, record, { flush: "post" });
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  window.addEventListener("pointerdown", () => { dragging = true; wheel = null; }, options);
  function release() {
    dragging = false;
    queueMicrotask(record);
  }
  window.addEventListener("pointerup", release, options);
  window.addEventListener("pointercancel", release, options);
  window.addEventListener("blur", release, options);
  window.addEventListener("keydown", () => { wheel = null; }, options);
  window.addEventListener("wheel", e => {
    if (wheel !== e.target) lastWheel = -Infinity;
    wheel = e.target;
  }, options);
  onUnmounted(() => events.abort());
  return { step, canUndo, canRedo };
}
