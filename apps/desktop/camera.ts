import { logFailure } from "./log";
/** System cameras and UVC capture cards share one video-only input API. */
export async function listInputs() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === "videoinput");
}
/** Maximum time to wait for a requested camera to open and start playing. */
export const CAMERA_TIMEOUT_MS = 6000;
/** Shorter budget for upgrading to an advertised external camera after the default opened. */
export const PREFERRED_CAMERA_TIMEOUT_MS = 2500;

/** Return a playing input. A failed or stalled switch leaves the caller's previous stream untouched. */
export async function connectInput(
  id: string,
  maxDimension: number,
  budget = CAMERA_TIMEOUT_MS,
) {
  let stream: MediaStream | undefined;
  let expired = false;
  let stage = "open";
  let timer: number | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      expired = true;
      stream?.getTracks().forEach((t) => t.stop());
      logFailure("camera.timeout", { stage, budgetMs: budget, deviceId: id.slice(0, 8) });
      reject(new DOMException(`Camera ${stage} timed out after ${budget} ms`, "TimeoutError"));
    }, budget);
  });
  try {
    const opening = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        deviceId: id ? { exact: id } : undefined,
        width: { ideal: maxDimension, max: maxDimension },
        height: { ideal: maxDimension, max: maxDimension },
        resizeMode: { ideal: "none" },
      } as MediaTrackConstraints,
    });
    /** Release a stream that finishes opening after the deadline already won. */
    void opening.then(
      (late) => {
        if (expired) late.getTracks().forEach((t) => t.stop());
      },
      () => {},
    );
    stream = await Promise.race([opening, deadline]);
    stage = "play";
    const input = document.createElement("video");
    input.muted = true;
    input.srcObject = stream;
    const track = stream.getVideoTracks()[0];
    await Promise.race([input.play(), deadline]);
    if (track.readyState === "ended") throw new DOMException("Disconnected", "NotFoundError");
    return { input, track };
  } catch (error) {
    stream?.getTracks().forEach((t) => t.stop());
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Prefer identifiable capture hardware including iPhone Continuity Camera, excluding virtual and desk views. */
export function preferredInput(inputs: Pick<MediaDeviceInfo, "deviceId" | "label">[]) {
  const candidates = inputs.filter(
    (d) =>
      d.deviceId &&
      d.label &&
      !/virtual|OBS|Snap Camera|Desk View|桌面视图|桌上視角|デスクビュー|虚拟/i.test(d.label),
  );
  const internal = /built[ -]?in|integrated|facetime|internal|内建|内置|內建|内蔵/i;
  const external = candidates.filter((d) => !internal.test(d.label));
  return (
    external.find((d) =>
      /iPhone|continuity|连续互通|接力相機|連係カメラ|USB|UVC|HDMI|capture|cam link|external|logitech|sony|ILCE-|EOS|外接|采集|外付/i.test(
        d.label,
      ),
    )?.deviceId ??
    (candidates.some((d) => internal.test(d.label)) ? external[0]?.deviceId : undefined) ??
    ""
  );
}
