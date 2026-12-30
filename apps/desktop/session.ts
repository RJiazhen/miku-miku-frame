import type { Capture } from "./snapshot";
import { ref, computed } from "vue";
import { photoURL, usePhotos } from "./photos";
import type { guestOutput } from "./guest";

/** One camera session can serve many visitors without changing the composition. */
export function useSession(
  canvas: HTMLCanvasElement,
  guest: ReturnType<typeof guestOutput>,
  compose: (image?: ImageBitmap, original?: string) => Capture,
) {
  const history = usePhotos();
  const phase = ref<"live" | "countdown" | "exposing" | "review">("live");
  const delay = ref(3),
    remaining = ref(0),
    failed = ref(false),
    attempt = ref(0);
  const reviewing = computed(() => phase.value === "review");
  const direct = ref(false),
    sony = ref(false),
    supported = ref(false),
    exposureError = ref(false);
  let record: Capture | undefined;
  let sequence = 0;
  void fetch(photoURL("shutter"))
    .then((r) => r.json())
    .then((ok) => {
      supported.value = ok.enabled === true;
      sony.value = ok.sony === true;
    })
    .catch(() => {});
  let deadline = 0;

  /** Return to live video without deleting any saved attempts. */
  function resume() {
    record = undefined;
    sequence++;
    exposureError.value = false;
    phase.value = "live";
    remaining.value = 0;
    failed.value = false;
    guest.present(0, false);
  }
  /** Start the next visitor with the same camera, framing and shutter delay. */
  function next() {
    resume();
    attempt.value = 0;
  }
  /** Start or retake using the selected delay. Fire only on a fresh video frame. */
  function capture() {
    if (history.saving.value || phase.value === "countdown") return;
    resume();
    deadline = performance.now() + delay.value * 1000;
    phase.value = "countdown";
    remaining.value = delay.value;
    guest.present(remaining.value, false);
  }
  /** Retry uses the same frozen pixels; no extra image is created on success. */
  async function save() {
    if (!reviewing.value || history.saving.value) return;
    failed.value = false;
    try {
      await history.save(canvas, record!);
    } catch (error) {
      console.error(error);
      failed.value = true;
    }
  }
  /** Count elapsed wall time instead of rendered frames, then freeze the clean composite. */
  async function afterRender(cameraConnected: boolean) {
    if (phase.value !== "countdown") return;
    const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    if (seconds !== remaining.value) {
      remaining.value = seconds;
      guest.present(seconds, false);
    }
    if (seconds) return;
    phase.value = "exposing";
    const shot = sequence;
    try {
      if (cameraConnected && direct.value) {
        const response = await fetch(photoURL("shutter"), { method: "POST" });
        if (!response.ok) throw Error("Shutter failed");
        const image = await createImageBitmap(await response.blob());
        try {
          if (shot !== sequence) return;
          record = compose(image, response.headers.get("X-Original") ?? undefined);
        } finally {
          image.close();
        }
      } else {
        record = compose();
      }
    } catch (error) {
      if (shot !== sequence) return;
      console.error(error);
      resume();
      exposureError.value = true;
      return;
    }
    phase.value = "review";
    attempt.value++;
    guest.present(0, true);
    void save();
  }
  return {
    ...history,
    direct,
    supported,
    sony,
    exposureError,
    delay,
    remaining,
    phase,
    attempt,
    reviewing,
    failed,
    capture,
    next,
    resume,
    afterRender,
    save,
  };
}
