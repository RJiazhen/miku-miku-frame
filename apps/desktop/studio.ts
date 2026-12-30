import { snapshotScene, snapshotModel, modelArchive, type Capture } from "./snapshot";
import darknessURL from "./darkness.vrm?url";
import { useCameraColor } from "./cameraColor";
import { useOptics } from "./optics";
import { useLighting } from "./lighting";
import { useCharacter } from "./character";
import { useSession } from "./session";
import { usePlacement } from "./placement";
import { ref, onMounted, onUnmounted, watch } from "vue";
import { guestOutput } from "./guest";
import {
  listInputs,
  connectInput,
  preferredInput,
  PREFERRED_CAMERA_TIMEOUT_MS,
} from "./camera";
import { AR } from "js-aruco2/src/aruco.js";
import { POS } from "js-aruco2/src/posit1.js";
import * as T from "three";
import { avatars, mannequin, readModel, disposeModel } from "./models";
import { photoURL } from "./photos";
import { errorDetails, logEvent, logFailure } from "./log";
/** Bind the operator controls to one camera and one shared composition. */
export function useStudio() {
  const character = useCharacter();
  const stage = ref<HTMLElement>();
  const editing = ref(false);
  const trackpad = ref(false);
  let checkingTrackpad = false;
  async function refreshTrackpad() {
    if (checkingTrackpad) return;
    checkingTrackpad = true;
    try {
      const result = await fetch(photoURL("trackpad"), { cache: "no-store" });
      trackpad.value = result.ok && (await result.json()) === true;
    } catch { trackpad.value = false; }
    finally { checkingTrackpad = false; }
  }
  watch(editing, (active, _, cleanup) => {
    if (!active) return;
    void refreshTrackpad();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshTrackpad();
    }, 5000);
    cleanup(() => window.clearInterval(timer));
  });
  const offlineCamera = new T.PerspectiveCamera();
  const status = ref("模型载入中…");
  const ready = ref(false),
    busy = ref(false),
    live = ref(false),
    connecting = ref(false),
    tracked = ref(false);
  const signal = ref(""),
    quality = ref(1280),
    device = ref<string | null>(null);
  const devices = ref<{ label: string; value: string }[]>([]);
  let animation = 0,
    disposed = false;
  let video = document.createElement("video");
  video.muted = true;

  const frame = document.createElement("canvas");
  const ctx = frame.getContext("2d", { willReadFrequently: true })!;
  const detector = new AR.Detector();
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const guest = guestOutput(renderer.domElement);
  const session = useSession(renderer.domElement, guest, compose);
  /** Cancel the countdown if there is no usable shot. */
  function cancelLostFrame() {
    if (session.phase.value !== "countdown") return;
    session.resume();
    status.value = "拍摄已取消 · 请检查视频或定位";
    messageUntil = performance.now() + 2500;
  }
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(45, 16 / 9, 0.01, 500);
  const lens = useOptics(camera, session.sony, session.direct, session.phase);
  const correction = useCameraColor(renderer, lens.optics);
  const anchor = new T.Group(),
    turn = new T.Group();
  const placement = usePlacement(camera, anchor, renderer.domElement, turn);
  const { mode, scan } = placement;
  const lighting = useLighting(scene, turn);
  const editor = {
    character, modelVersion: ref(0), vertical: ref(camera.fov), walking: ref(false),
    transforming: ref(""),
    observer: new T.PerspectiveCamera(48, 1, 0.01, 1000),
    hair: character.hair, lighting, scene, camera, placement, live,
    optics: lens.optics, color: correction.settings,
    showGrid: ref(true),
    showVideo: ref(true),
    plate: new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ toneMapped: false })),
    draw: undefined as (() => void) | undefined,
  };
  anchor.add(turn);
  scene.add(anchor);
  scene.background = new T.Color(0x101d26);
  renderer.setSize(960, 540);
  let last = 0;
  let archive = modelArchive(null);
  /** Center the feet and normalize height to one marker width. */
  function mount(object: T.Object3D, source: string | null = photoURL("model")) {
    archive = modelArchive(source);
    const model = new T.Group();
    model.add(object);
    const box = new T.Box3().setFromObject(model);
    const center = box.getCenter(new T.Vector3());
    const avatar = avatars.get(object);
    const feet = avatar
      ? [avatar.humanoid.getRawBoneNode("leftFoot"), avatar.humanoid.getRawBoneNode("rightFoot")]
      : [object.getObjectByName("左足首"), object.getObjectByName("右足首")];
    const midpoint = feet[0] && feet[1]
      ? feet[0].getWorldPosition(new T.Vector3()).lerp(feet[1].getWorldPosition(new T.Vector3()), 0.5)
      : center;
    const height = box.max.y - box.min.y;
    placement.setGround((midpoint.x - center.x) / height, (midpoint.z - center.z) / height);
    object.position.sub(new T.Vector3(center.x, box.min.y, center.z));
    model.scale.setScalar(1 / height);
    model.position.y = -0.5;
    disposeModel(turn);
    turn.clear().add(model);
    editor.modelVersion.value++;
    character.bind(object instanceof T.SkinnedMesh ? object : undefined, avatar);
  }
  /** Estimate pose in camera coordinates and flip depth for WebGL. */
  function track() {
    const { width: w, height: h } = frame;
    const mark = detector.detect(ctx.getImageData(0, 0, w, h)).find((m) => m.id === 7);
    if (!mark) return false;
    const pose = new POS.Posit(1, (h / 2) * camera.projectionMatrix.elements[5]).pose(
      mark.corners.map(({ x, y }) => ({ x: x - w / 2, y: h / 2 - y })),
    );
    const [a, b, c] = pose.bestRotation,
      [x, y, z] = pose.bestTranslation;
    if (!(z > 0)) return false;
    const matrix = new T.Matrix4().set(...a, 0, ...b, 0, ...c.map((v) => -v), 0, 0, 0, 0, 1);
    matrix.scale(new T.Vector3(1, 1, -1));
    anchor.quaternion.setFromRotationMatrix(matrix);
    anchor.position.set(x, y, -z);
    return true;
  }
  /** Re-render at the original resolution only when the camera and preview have matching crops. */
  function compose(image?: ImageBitmap, originalName?: string): Capture {
    let raw: HTMLCanvasElement | undefined;
    if (!live.value) {
      raw = document.createElement("canvas");
      raw.width = 1920;
      raw.height = Math.round(raw.width / camera.aspect);
      const background = raw.getContext("2d")!;
      background.fillStyle = "#" + (scene.background as T.Color).getHexString();
      background.fillRect(0, 0, raw.width, raw.height);
    } else if (!image) {
      if (video.readyState < 2 || !video.videoWidth) throw Error("No camera frame");
      raw = document.createElement("canvas");
      raw.width = video.videoWidth;
      raw.height = video.videoHeight;
      raw.getContext("2d")!.drawImage(video, 0, 0);
    }
    const source = image ?? raw!;
    const { width, height } = source;
    if (
      Math.abs(width / height - camera.aspect) > 0.005 ||
      Math.max(width, height) > renderer.capabilities.maxTextureSize
    )
      throw Error("Incompatible camera frame");
    const original = scene.background;
    const texture = new T.CanvasTexture(source);
    // ImageBitmap does not honor WebGL's UNPACK_FLIP_Y flag.
    if (image) {
      texture.repeat.y = -1;
      texture.offset.y = 1;
    }
    texture.colorSpace = T.SRGBColorSpace;
    try {
      renderer.setSize(width, height);
      scene.background = texture;
      correction.draw(scene, camera);
      const root = turn.children[0].children[0];
      const record = snapshotScene(scene, camera, snapshotModel(root, modelName.value));
      const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
      const { deviceId, groupId, ...settings } = track?.getSettings() ?? {};
      const sceneData = {
        ...record,
        original: originalName,
        width,
        height,
        input: {
          name: track?.label ?? "Photo Placeholder",
          settings,
          source: !live.value ? "placeholder" : image ? (session.sony.value ? "Sony" : "external") : "video",
        },
        optics: { ...lens.optics, ...correction.effective(), equivalentFocal: 18 / (camera.aspect * Math.tan(T.MathUtils.degToRad(camera.fov) / 2)) },
        lighting: { ...lighting.settings },
        character: {
          pose: character.pose.value,
          expression: character.expression.value,
          frame: character.motionFrame(),
        },
        placement: {
          mode: mode.value,
          manual: placement.manual.value,
          wall: placement.wall.value,
          size: placement.size.value,
        },
      };
      return { scene: sceneData, archive, original: raw };
    } finally {
      scene.background = original;
      texture.dispose();
    }
  }
  /** Limit only the live drawing buffer. Preserve the camera crop and locked pose. */
  function fitPreview() {
    const width = live.value ? Math.min(quality.value, video.videoWidth) : quality.value;
    const height = Math.round(width / camera.aspect);
    if (renderer.domElement.width !== width || renderer.domElement.height !== height)
      renderer.setSize(width, height);
  }
  /** Keep detection and background on the same frame. */
  function render(time = 0) {
    if (disposed) return;
    animation = requestAnimationFrame(render);
    const interval = 1000 / 24;
    if (session.phase.value === "exposing" || session.reviewing.value || time - last < interval)
      return;
    last = time - ((time - last) % interval);
    if (!live.value) {
      if (session.phase.value === "live") lighting.update(null, time);
      fitPreview();
      character.update(time, session.phase.value === "live");
      placement.renderControls(!editing.value && session.phase.value === "live");
      correction.draw(scene, camera);
      editor.draw?.();
      void session.afterRender(false);
      return;
    }
    if (video.readyState < 2 || busy.value) {
      cancelLostFrame();
      tracked.value = false;
      return;
    }
    fitPreview();
    if (mode.value === "scan") {
      ctx.drawImage(video, 0, 0, frame.width, frame.height);
      anchor.visible = track();
    }
    tracked.value = anchor.visible;
    if (!tracked.value) cancelLostFrame();
    if (time >= messageUntil) {
      status.value =
        mode.value === "locked"
          ? "构图已锁定 · 可拍摄"
          : mode.value === "edit"
            ? "拖动彩色轴或圆环调整模型 · 滚轮或双指缩放"
            : anchor.visible
              ? "已识别 · 暂停定位后可撤掉标记"
              : "请将完整标记放入画面，或暂停定位";
    }
    if (session.phase.value === "live") lighting.update(video, time);
    if (anchor.visible) character.update(time, session.phase.value === "live");
    placement.renderControls(!editing.value && session.phase.value === "live");
    correction.draw(scene, camera);
    editor.draw?.();
    void session.afterRender(true);
  }
  let manualInput = false;
  let revision = 0;
  let messageUntil = 0;
  /** List video inputs without opening a stream. Ignore older asynchronous results. */
  async function refreshDevices() {
    const current = ++revision;
    try {
      const inputs = await listInputs();
      if (current !== revision) return;
      logEvent("camera.devices", {
        devices: inputs.map((input) => ({
          label: input.label || "(unlabeled)",
          deviceId: input.deviceId.slice(0, 8),
        })),
      });
      devices.value = inputs.length
        ? [
            { label: "默认摄像头", value: "" },
            ...inputs
              .filter((d) => d.deviceId)
              .map((d, i) => ({ label: d.label || "摄像头 " + (i + 1), value: d.deviceId })),
          ]
        : [];
      if (!live.value && !busy.value) {
        if (!devices.value.some((d) => d.value === device.value)) manualInput = false;
        if (!manualInput) device.value = inputs.length ? preferredInput(inputs) : null;
      }
    } catch (error) {
      logFailure("camera.devices.failed", errorDetails(error));
      console.error(error);
      status.value = "无法读取相机列表，请检查系统权限";
    }
  }
  /** Stop preview and close the guest window before returning to camera setup. */
  function stopCamera(message: string) {
    logEvent("camera.stop", { reason: message });
    lens.disconnect();
    if (live.value) {
      camera.position.copy(offlineCamera.position);
      camera.quaternion.copy(offlineCamera.quaternion);
      camera.fov = offlineCamera.fov;
      camera.aspect = offlineCamera.aspect;
      camera.updateProjectionMatrix();
    }
    live.value = false;
    if (disposed) cancelAnimationFrame(animation);
    else placement.pause();
    session.next();
    guest.close();
    signal.value = "未连接";
    tracked.value = false;
    const stream = video.srcObject as MediaStream | null;
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    if (scene.background instanceof T.Texture) scene.background.dispose();
    scene.background = new T.Color(0x101d26);
    status.value = message;
    if (!disposed) void refreshDevices();
  }
  /** Keep the previous camera active until the requested stream plays. */
  async function start() {
    const previous = video.srcObject as MediaStream | null;
    const requested = device.value;
    if (requested === null || !ready.value || busy.value) return;
    const startedAt = performance.now();
    logEvent("camera.connect.start", {
      requested: requested || "default",
      label: devices.value.find((item) => item.value === requested)?.label ?? "",
      manualInput,
      hadPrevious: !!previous,
    });
    busy.value = true;
    tracked.value = false;
    connecting.value = true;
    status.value = "正在连接相机…";
    try {
      const limit = renderer.capabilities.maxTextureSize;
      let connection = await connectInput(requested, limit);
      logEvent("camera.connect.opened", {
        label: connection.track.label,
        deviceId: connection.track.getSettings().deviceId?.slice(0, 8) ?? "",
        elapsedMs: Math.round(performance.now() - startedAt),
      });
      // Permission may reveal device labels only after the first stream opens.
      if (!requested && !manualInput && !previous && !disposed) {
        try {
          const inputs = await listInputs();
          const preferred = preferredInput(inputs);
          if (preferred && preferred !== connection.track.getSettings().deviceId && !disposed) {
            logEvent("camera.preferred.try", {
              label: inputs.find((input) => input.deviceId === preferred)?.label ?? "",
              deviceId: preferred.slice(0, 8),
            });
            const external = await connectInput(preferred, limit, PREFERRED_CAMERA_TIMEOUT_MS);
            logEvent("camera.preferred.opened", {
              label: external.track.label,
              elapsedMs: Math.round(performance.now() - startedAt),
            });
            connection.track.stop();
            connection = external;
          }
        } catch (error) {
          logEvent("camera.preferred.skipped", errorDetails(error));
          // The default stream is usable even if an advertised external camera is busy.
        }
      }
      const { input: next, track } = connection;
      if (disposed) {
        track.stop();
        return;
      }
      const fps = track.getSettings().frameRate;
      signal.value =
        next.videoWidth + " × " + next.videoHeight + (fps ? " · " + Math.round(fps) + " fps" : "");
      logEvent("camera.connect.ready", {
        label: track.label,
        deviceId: track.getSettings().deviceId?.slice(0, 8) ?? "",
        width: next.videoWidth,
        height: next.videoHeight,
        fps: fps ? Math.round(fps) : null,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
      if (mode.value === "scan") scan();
      video = next;
      if (lighting.settings.auto) lighting.reset();
      previous?.getTracks().forEach((t) => t.stop());
      track.addEventListener("ended", () => {
        if (video !== next || disposed) return;
        logEvent("camera.ended", { label: track.label });
        stopCamera("相机已断开，请重新选择");
        void refreshDevices();
      });
      frame.width = 640;
      frame.height = Math.round((640 * video.videoHeight) / video.videoWidth);
      if (!live.value) {
        offlineCamera.copy(camera, false);
        camera.position.set(0, 0, 0);
        camera.quaternion.identity();
        camera.fov = 45;
      }
      camera.aspect = video.videoWidth / video.videoHeight;
      camera.updateProjectionMatrix();
      lens.bind(track);
      const texture = new T.VideoTexture(video);
      texture.colorSpace = T.SRGBColorSpace;
      if (scene.background instanceof T.Texture) scene.background.dispose();
      scene.background = texture;
      live.value = true;
      fitPreview();
      messageUntil = 0;

      await refreshDevices();
      device.value = track.getSettings().deviceId || "";
    } catch (error) {
      await refreshDevices();
      if (live.value) device.value = previous?.getVideoTracks()[0].getSettings().deviceId || "";
      status.value =
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "请在系统设置中允许应用访问相机"
          : error instanceof DOMException && error.name === "TimeoutError"
            ? "相机连接超时，请检查连接或占用情况"
            : "无法连接相机，请检查连接或占用情况";
      messageUntil = performance.now() + 5000;
      logFailure("camera.connect.failed", {
        requested: requested || "default",
        elapsedMs: Math.round(performance.now() - startedAt),
        ...errorDetails(error),
      });
      console.error(error);
    } finally {
      connecting.value = false;
      busy.value = false;
    }
  }
  /** Apply user changes only to active capture. */
  function configure(id: string) {
    manualInput = true;
    device.value = id;

    if (live.value) void start();
  }
  /** Toggle the current input. */
  function toggleCamera() {
    return live.value ? stopCamera("相机已断开") : start();
  }
  const modelName = ref("载入中…");
  const builtin = ref(false);
  const preference = location.hash === "#verify" ? "verifyBuiltin" : "useBuiltin";
  const savedName = preference + ":filename";
  const historyKey = preference + ":models";
  type Entry = { key: string; label: string };
  const recentModels = ref<Entry[]>([]);
  /** Commit the last successful selection and keep distinct files in recency order. */
  function remember(entry: Entry) {
    recentModels.value = [entry, ...recentModels.value.filter((item) => item.key !== entry.key)];
    localStorage.setItem(historyKey, JSON.stringify(recentModels.value));
    localStorage.removeItem(preference);
    builtin.value = false;
    modelName.value = entry.label;
  }
  /** Resolve only immutable local assets or the previous version's single model. */
  async function loadRecent(entry: Entry) {
    const source = photoURL(entry.key);
    const response = await fetch(source, { cache: "no-store" });
    if (!response.ok || response.status === 204) throw Error("找不到模型文件");
    const model = await readModel(await response.arrayBuffer());
    mount(model, source);
    remember(entry);
  }
  /** Keep the current model active until the requested model finishes loading. */
  async function selectModel(key: string) {
    const entry = recentModels.value.find((item) => item.key === key);
    if (!entry || busy.value) return;
    busy.value = true;
    try {
      await loadRecent(entry);
      status.value = "已切换至 " + entry.label;
    } catch (error) {
      status.value = "切换失败 · " + String(error);
    } finally {
      busy.value = false;
    }
  }
  /** Load the bundled avatar without deleting the previously imported file. */
  async function loadBuiltin() {
    const response = await fetch(darknessURL);
    if (!response.ok) throw Error("内置 VRM 不可用");
    const model = await readModel(await response.arrayBuffer());
    if (!avatars.has(model)) throw Error("内置 VRM 无效");
    mount(model, darknessURL);
    builtin.value = true;
    modelName.value = "ダークネス渋";
  }
  /** Switch the persistent default only after successful loading. */
  async function restoreBuiltin() {
    busy.value = true;
    try {
      await loadBuiltin();
      localStorage.setItem(preference, "1");
      status.value = "已切换至内置角色";
    } catch (error) {
      status.value = String(error);
    } finally {
      busy.value = false;
    }
  }
  /** Save validated local assets only after parsing and resolving their textures. */
  async function importModel(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || busy.value) return;
    busy.value = true;
    status.value = "正在导入模型…";
    try {
      if (file.size > 128 * 1024 * 1024) throw Error("文件超过 128 MB");
      const model = await readModel(await file.arrayBuffer());
      let key: string;
      try {
        const format = model instanceof T.SkinnedMesh ? "zip" : avatars.has(model) ? "vrm" : "glb";
        const result = await fetch(photoURL("archive?format=" + format), {
          method: "POST",
          body: file.slice(),
        });
        if (!result.ok) throw Error("模型存储失败");
        key = await result.json();
      } catch (error) {
        disposeModel(model);
        throw error;
      }
      mount(model, photoURL(key));
      remember({ key, label: file.name });
      status.value = "已导入 " + file.name;
    } catch (error) {
      status.value = "导入失败 · " + String(error);
    } finally {
      busy.value = false;
      messageUntil = performance.now() + 4000;
    }
  }
  /** Missing assets must never prevent camera setup or end-to-end tests. */
  async function restoreSelection() {
    try {
      const stored = localStorage.getItem(historyKey);
      recentModels.value = stored ? JSON.parse(stored) : [];
      if (!stored) {
        const old = await fetch(photoURL("model"), { method: "HEAD", cache: "no-store" });
        if (old.ok && old.status !== 204) {
          recentModels.value = [
            { key: "model", label: localStorage.getItem(savedName) || "本地 PMX" },
          ];
          localStorage.setItem(historyKey, JSON.stringify(recentModels.value));
        }
      }
      if (localStorage.getItem(preference) || !recentModels.value.length) await loadBuiltin();
      else await loadRecent(recentModels.value[0]);
      status.value = "定位已暂停 · 可连接相机显示画面";
    } catch (error) {
      console.error(error);
      mount(mannequin(), null);
      modelName.value = "备用人偶";
      status.value = "无法载入上次的模型，已使用测试人偶";
    }
  }
  /** Restore the previous session before enabling camera controls. */
  async function init() {
    if (location.hash === "#verify") {
      localStorage.removeItem(preference);
      localStorage.removeItem(savedName);
      localStorage.removeItem(historyKey);
    }
    await restoreSelection();
    if (disposed) return;
    placement.edit(true);
    ready.value = true;
    render(performance.now());
    if (location.hash === "#verify")
      await import("./verify").then((m) =>
        m.verify(
          () => video,
          guest,
          devices,
          device,
          placement,
          character,
          restoreSelection,
          lighting.settings,
          lens.optics,
          camera,
          session.sony,
          editor.plate,
          editor.observer,
          trackpad,
        ),
      );
  }
  /** Switch transform tools only while the operator is editing the composition. */
  function switchTool(event: KeyboardEvent) {
    if (
      !ready.value ||
      busy.value ||
      mode.value !== "edit" ||
      session.phase.value !== "live" ||
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      (event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable], [role="textbox"]')) ||
      Array.from(
        document.querySelectorAll(".n-dropdown-menu, .n-base-select-menu, .n-popover, .n-drawer, dialog[open]"),
      ).some((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")
    )
      return;
    if (editing.value) return;
    const tool = ({ g: "translate", r: "rotate", s: "scale" } as const)[
      event.key.toLowerCase() as "g" | "r" | "s"
    ];
    if (!tool) return;
    event.preventDefault();
    placement.tool.value = tool;
  }
  onMounted(() => {
    void refreshTrackpad();
    window.addEventListener("focus", refreshTrackpad);
    window.addEventListener("keydown", switchTool);
    stage.value!.append(renderer.domElement);
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
    void refreshDevices();
    void init();
  });
  onUnmounted(() => {
    window.removeEventListener("focus", refreshTrackpad);
    window.removeEventListener("keydown", switchTool);
    disposed = true;
    navigator.mediaDevices.removeEventListener("devicechange", refreshDevices);
    stopCamera("");
    character.hair.bind();
    disposeModel(turn);
    placement.disposeControls();
    correction.dispose();
    renderer.dispose();
  });
  return {
    stage,
    editor,
    editing,
    trackpad,
    status,
    ready,
    busy,
    live,
    connecting,
    tracked,
    signal,
    optics: lens.optics,
    connectSony: lens.connectSony,
    light: lighting.settings,
    quality,
    device,
    devices,
    character,
    ...placement,
    toggleTracking() {
      if (!live.value || busy.value || mode.value === "locked") return;
      if (mode.value === "scan") placement.pause();
      else scan();
      tracked.value = anchor.visible;
    },
    guest,
    configure,
    toggleCamera,
    ...session,
    modelName,
    builtin,
    restoreBuiltin,
    importModel,
    recentModels,
    selectModel,
  };
}
