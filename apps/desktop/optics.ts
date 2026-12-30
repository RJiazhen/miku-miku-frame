import { roundAngle } from "./angles";
import { reactive, watch, type Ref } from "vue";
import type { PerspectiveCamera } from "three";
import { photoURL } from "./photos";

/** Convert a horizontal viewing angle to the vertical projection used by Three.js. */
export function verticalFov(horizontal: number, aspect: number) {
  return (360 / Math.PI) * Math.atan(Math.tan((horizontal * Math.PI) / 360) / aspect);
}

/** Match projection only from reported optics or explicit operator input. */
export function useOptics(
  camera: PerspectiveCamera,
  sony: Ref<boolean>,
  direct: Ref<boolean>,
  phase: Ref<string>,
) {
  const optics = reactive({
    deviceAngle: null as number | null,
    deviceEV: null as number | null,
    temperature: null as number | null,
    manual: 72.7,
    auto: true,
    width: null as number | null,
    focal: null as number | null,
    horizontal: 72.7,
    zoom: null as number | null,
    source: "手动",
    connection: "未连接",
    connected: false,
    connecting: false,
  });
  let track: MediaStreamTrack | undefined;
  let timer: number | undefined;
  let revision = 0;
  /** Reuse the current projection during countdown, transfer and review. */
  function project() {
    if (!track || phase.value !== "live") return;
    const input = track.getSettings() as MediaTrackSettings & {
      exposureCompensation?: number;
      colorTemperature?: number;
      zoom?: number;
      horizontalFieldOfView?: number;
    };
    optics.zoom = Number.isFinite(input.zoom) ? input.zoom! : null;
    optics.deviceEV = Number.isFinite(input.exposureCompensation) ? input.exposureCompensation! : null;
    optics.temperature = Number.isFinite(input.colorTemperature) ? input.colorTemperature! : null;
    const reported = input.horizontalFieldOfView;
    let horizontal = optics.manual,
      source = "手动";
    if (optics.connected && optics.focal && optics.width) {
      horizontal = (360 / Math.PI) * Math.atan(optics.width / (2 * optics.focal));
      source = "Sony SDK";
    } else if (reported && reported > 0 && reported < 180) {
      horizontal = reported;
      source = "相机回传";
    }
    optics.deviceAngle = source === "手动" ? null : horizontal;
    if (!optics.auto) {
      horizontal = optics.manual;
      source = "手动";
    }
    optics.horizontal = horizontal;
    optics.source = source;
    const vertical = verticalFov(horizontal, camera.aspect);
    if (camera.fov !== vertical) {
      camera.fov = vertical;
      camera.updateProjectionMatrix();
    }
  }
  watch([() => optics.auto, () => optics.manual, () => optics.width, phase], project);
  /** Poll serially. A failed connection needs an explicit retry, never a shutter fallback. */
  async function poll(id: number) {
    if (id !== revision || !track) return;
    if (sony.value && optics.connecting && phase.value === "live") {
      try {
        const response = await fetch(photoURL("sony"), { cache: "no-store" });
        if (!response.ok) throw Error("Sony SDK");
        const result = await response.json();
        if (id !== revision) return;
        optics.connected = true;
        optics.connection = "已连接";
        optics.focal = result.focal;
      } catch {
        if (id !== revision) return;
        optics.connection = "连接失败，请检查 USB 和远程控制模式";
        optics.connecting = false;
        optics.connected = false;
        optics.focal = null;
      }
    }
    project();
    timer = window.setTimeout(() => void poll(id), 500);
  }
  /** Only opt in to the separate USB body for the selected preview input. */
  function connectSony() {
    if (!sony.value || !track) return;
    window.clearTimeout(timer);
    optics.connecting = true;
    optics.connection = "连接中…";
    void poll(++revision);
  }
  /** Invalidate outstanding reads so an old camera cannot change the new projection. */
  function disconnect() {
    ++revision;
    window.clearTimeout(timer);
    if (sony.value && optics.connecting)
      void fetch(photoURL("sony"), { method: "POST" }).catch(() => {});
    track = undefined;
    direct.value = false;
    Object.assign(optics, {
      deviceAngle: null,
      deviceEV: null,
      temperature: null,
      connecting: false,
      connected: false,
      connection: "未连接",
      focal: null,
      zoom: null,
      width: null,
    });
  }
  /** Preserve the previous 45 degree vertical default when no lens metadata exists. */
  function bind(input: MediaStreamTrack) {
    disconnect();
    track = input;
    optics.auto = true;
    const angle = (360 / Math.PI) * Math.atan(Math.tan(Math.PI / 8) * camera.aspect);
    optics.manual = roundAngle(angle);
    void poll(revision);
  }
  return { optics, bind, connectSony, disconnect };
}
