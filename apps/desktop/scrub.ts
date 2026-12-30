import { photoURL } from "./photos";

/** Remove a synthetic cursor warp from the physical drag distance. */
export function dragDelta(delta: number, width: number, edge: number) {
  return edge && delta * edge < -width / 2 ? delta + edge * (width - 9) : delta;
}

/** Adjust from the initial value, leaving ordinary clicks and keyboard entry intact. */
export function scrub(
  event: PointerEvent,
  value: number | null,
  min: number,
  max: number,
  step: number,
  update: (v: number) => void,
) {
  const node = event.target;
  if (
    event.button !== 0 ||
    !(node instanceof HTMLElement) ||
    !node.matches("input:enabled, .drag-value") ||
    node.closest("[inert], [aria-disabled=true]")
  )
    return;
  const listeners = new AbortController();
  const options = { signal: listeners.signal, capture: true };
  let started = false;
  let previous = event.clientX,
    dx = 0,
    edge = 0,
    pending = false;
  const display = window.screen as Screen & { left?: number };
  const left = display.left ?? 0;
  const span = display.width;
  /** Ask the main process to move a held mouse only at a physical display edge. */
  async function wrap(direction: number) {
    pending = true;
    edge = direction;
    try {
      const response = await fetch(
        photoURL("cursor-wrap?edge=" + (direction > 0 ? "right" : "left")),
        { method: "POST", signal: listeners.signal },
      );
      if (!response.ok || !(await response.json())) edge = 0;
    } catch {
      edge = 0;
    } finally {
      pending = false;
    }
  }
  /** Finish on pointer release, cancellation or loss of window focus. */
  function end(e: Event) {
    if (e instanceof PointerEvent && e.pointerId !== event.pointerId) return;
    listeners.abort();
    document.body.classList.remove("scrubbing");
  }
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId !== event.pointerId) return;
      const change = e.clientX - previous;
      previous = e.clientX;
      const delta = dragDelta(change, span, edge);
      if (change !== delta) edge = 0;
      dx += delta;
      if (!started && Math.abs(dx) < 4) return;
      if (!started) {
        started = true;
        node.blur();
        if (node.hasPointerCapture(event.pointerId) || e.buttons === 1) {
          try {
            node.setPointerCapture(event.pointerId);
          } catch {
            /* Pointer already released. */
          }
        }
        document.body.classList.add("scrubbing");
      }
      e.preventDefault();
      if (e.pointerType === "mouse" && !pending && !edge && e.buttons === 1) {
        if (delta > 0 && e.screenX >= left + span - 3) void wrap(1);
        if (delta < 0 && e.screenX <= left + 2) void wrap(-1);
      }
      const base = value ?? min;
      dx = Math.max(((min - base) * 4) / step, Math.min(((max - base) * 4) / step, dx));
      const next = base + Math.round(dx / 4) * step;
      update(Math.min(max, Math.max(min, Number(next.toFixed(2)))));
    },
    options,
  );
  window.addEventListener("pointerup", end, options);
  window.addEventListener("pointercancel", end, options);
  window.addEventListener("blur", end, { signal: listeners.signal });
}
