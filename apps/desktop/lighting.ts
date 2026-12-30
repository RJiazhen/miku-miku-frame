import { roundAngle } from "./angles";
import { reactive, shallowRef, watch } from "vue";
import { Color, Euler, Quaternion, type Object3D, PointLight, Vector3, HemisphereLight, DirectionalLight, MathUtils, type Scene } from "three";

export type Lamp = PointLight | DirectionalLight | HemisphereLight;

const { clamp, degToRad } = MathUtils;
const width = 48,
  height = 27;
const neutral = { brightness: 100, warmth: 0, azimuth: 0, elevation: 32 };

/** Estimate light from the camera alone. Ignore saturated pixels when measuring color cast. */
export function estimateLight(data: Uint8ClampedArray) {
  let luminance = 0,
    horizontal = 0,
    vertical = 0,
    color = 0,
    weight = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      const l = (0.213 * r + 0.715 * g + 0.072 * b) / 255;
      const energy = l * l;
      luminance += l;
      horizontal += energy * ((x + 0.5) / width - 0.5);
      vertical += energy * (0.5 - (y + 0.5) / height);
      const peak = Math.max(r, g, b);
      if (peak < 35 || peak > 249) continue;
      const confidence = Math.max(0, 1 - (peak - Math.min(r, g, b)) / (peak * 0.48)) * l;
      color += (confidence * (r - b)) / (r + b + 1);
      weight += confidence;
    }
  }
  const mean = luminance / (width * height);
  const normalization = Math.max(luminance, width * height * 0.12);
  return {
    brightness: clamp(46 + mean * 108, 50, 145),
    warmth: clamp((400 * color) / Math.max(weight, width * height * 0.04), -75, 75),
    azimuth: clamp((420 * horizontal) / normalization, -70, 70),
    elevation: clamp(32 + (360 * vertical) / normalization, -40, 75),
  };
}

/** Smooth estimates in preview and keep the exact same lights for shutter and review. */
export function useLighting(scene: Scene, subject: Object3D) {
  const settings = reactive({ auto: true, ...neutral });
  const fill = new HemisphereLight();
  const key = new DirectionalLight();
  const rim = new DirectionalLight();
  key.name = "主光";
  rim.name = "轮廓光";
  fill.name = "环境光";
  const automatic = [key, rim, fill];
  const manual = automatic.map((source) => {
    const copy = source.clone();
    copy.name = "手动" + source.name;
    copy.visible = false;
    return copy;
  });
  const lamps = shallowRef<Lamp[]>([...manual]);
  const excluded = reactive(new Set<string>());
  /** Group membership affects future deltas only, never the lamp's visibility. */
  function include(source: Lamp, checked: boolean) {
    if (checked) excluded.delete(source.uuid);
    else excluded.add(source.uuid);
  }
  /** Toggle all current manual sources. New lamps start linked by default. */
  function includeAll(checked: boolean) {
    for (const lamp of lamps.value) include(lamp, checked);
  }
  const previous = { ...neutral };
  let restoring = false;
  /** Restore controls as one snapshot without applying intermediate slider deltas. */
  function loadControls(values: typeof neutral) {
    restoring = true;
    try {
      Object.assign(settings, values);
      rememberGroup();
    } finally {
      restoring = false;
    }
  }
  const unmuted = new WeakMap<Lamp, number>();
  /** Compute the channel gains used by camera matching and group adjustments. */
  function tintAt(warmth: number) {
    const t = warmth / 100;
    return new Color(1 + 0.35 * t, 1 - 0.08 * Math.abs(t), 1 - 0.45 * t);
  }
  /** Aim the group's reference axis in camera-relative azimuth and elevation. */
  function orientation(values: typeof neutral) {
    return new Quaternion().setFromEuler(new Euler(
      -degToRad(values.elevation), degToRad(values.azimuth), 0, "YXZ",
    ));
  }
  /** Apply only the change in group controls, preserving differences between lamps. */
  function adjustGroup() {
    if (settings.auto || restoring) return;
    const color = tintAt(settings.warmth);
    const old = tintAt(previous.warmth);
    color.setRGB(color.r / old.r, color.g / old.g, color.b / old.b);
    const rotation = orientation(settings).multiply(orientation(previous).invert());
    const pivot = subject.getWorldPosition(new Vector3());
    for (const lamp of lamps.value) {
      if (excluded.has(lamp.uuid)) continue;
      if (settings.brightness !== previous.brightness) {
        if (previous.brightness) unmuted.set(lamp, lamp.intensity * 100 / previous.brightness);
        lamp.intensity = (unmuted.get(lamp) ?? lamp.intensity) * settings.brightness / 100;
      }
      if (settings.warmth !== previous.warmth) {
        lamp.color.multiply(color);
        if (lamp instanceof HemisphereLight) lamp.groundColor.multiply(color);
      }
      if (settings.azimuth !== previous.azimuth || settings.elevation !== previous.elevation) {
        if (lamp instanceof PointLight) lamp.position.sub(pivot);
        lamp.position.applyQuaternion(rotation);
        if (lamp instanceof PointLight) lamp.position.add(pivot);
      }
    }
    rememberGroup();
  }
  /** Set the baseline after a rig switch without transforming additional sources. */
  function rememberGroup() {
    for (const field of Object.keys(previous) as (keyof typeof previous)[]) previous[field] = settings[field];
  }
  /** Keep the edited intensity recoverable when group gain is zero. */
  function setIntensity(lamp: Lamp, intensity: number) {
    const muted = !settings.brightness && !excluded.has(lamp.uuid);
    if (muted) unmuted.set(lamp, intensity);
    lamp.intensity = muted ? 0 : intensity;
  }
  const saved = { ...neutral };
  const lastAutomatic = { ...neutral };
  let initialized = false;
  let last = -Infinity;
  scene.add(...automatic, ...manual);
  let count = 0;
  /** Seed manual mode from the current estimate once, then retain its own settings. */
  watch(() => settings.auto, (auto) => {
    for (const field of Object.keys(neutral) as (keyof typeof neutral)[]) {
      if (!auto) lastAutomatic[field] = settings[field];
      if (auto || !initialized) saved[field] = settings[field];
    }
    const first = !initialized;
    initialized = true;
    loadControls(auto ? neutral : saved);
    for (const source of automatic) source.visible = auto;
    for (const source of lamps.value) source.visible = !auto;
    last = -Infinity;
    if (auto || first) applyDefaults(auto ? automatic : manual);
  }, { flush: "sync" });
  watch(() => [settings.brightness, settings.warmth, settings.azimuth, settings.elevation], adjustGroup, { flush: "sync" });
  /** Adding a lamp enters manual mode so its influence is immediately visible. */
  function add(point: boolean, center: Vector3) {
    settings.auto = false;
    const lamp = point ? new PointLight(0xffffff, 6) : new DirectionalLight(0xffffff, 1);
    lamp.name = (point ? "点光源 " : "平行光 ") + ++count;
    lamp.position.set(1, 1, 1);
    if (point) lamp.position.add(center);
    setIntensity(lamp, lamp.intensity);
    scene.add(lamp);
    lamps.value = [...lamps.value, lamp];
    return lamp;
  }
  /** Remove only a manual source, including when its group is inactive. */
  function remove(lamp: Lamp) {
    if (!lamps.value.includes(lamp)) return;
    excluded.delete(lamp.uuid);
    scene.remove(lamp);
    lamps.value = lamps.value.filter((item) => item !== lamp);
    if (!manual.some((item) => item === lamp)) lamp.dispose();
  }
  /** Restore the default manual trio, retaining every additional light. */
  function restoreManual(fromAutomatic = false) {
    settings.auto = false;
    for (const source of manual) {
      if (!source.parent) scene.add(source);
      source.visible = true;
    }
    lamps.value = [...manual, ...lamps.value.filter((lamp) => !manual.some((item) => item === lamp))];
    loadControls(fromAutomatic ? lastAutomatic : neutral);
    applyDefaults(manual);
  }
  const sample = document.createElement("canvas");
  sample.width = width;
  sample.height = height;
  const ctx = sample.getContext("2d", { willReadFrequently: true })!;
  /** Start a new camera without inheriting color or direction from its predecessor. */
  function reset() {
    last = -Infinity;
    Object.assign(settings, neutral);
  }
  /** Limit readback to four tiny frames per second, outside the capture path. */
  function update(video: HTMLVideoElement | null, time: number) {
    if (!settings.auto) return;
    if (video) {
      if (time - last < 250) return;
      ctx.drawImage(video, 0, 0, width, height);
      const estimate = estimateLight(ctx.getImageData(0, 0, width, height).data);
      const blend = Number.isFinite(last) ? 0.32 : 1;
      for (const name of Object.keys(neutral) as (keyof typeof neutral)[]) {
        const diff = estimate[name] - settings[name];
        const next = settings[name] + (Math.abs(diff) < 2 ? diff : blend * diff);
        settings[name] =
          name === "azimuth" || name === "elevation" ? roundAngle(next) : Math.round(next);
      }
      last = time;
    }
    applyDefaults(automatic);
  }
  /** Build either default trio from the same settings. */
  function applyDefaults(active: typeof automatic) {
    const { brightness, warmth, azimuth, elevation } = settings;
    const gain = brightness / 100;
    const color = tintAt(warmth);
    const a = degToRad(azimuth),
      e = degToRad(elevation);
    const x = Math.sin(a) * Math.cos(e);
    for (const lamp of active) {
      lamp.color.copy(color);
      if (lamp instanceof HemisphereLight) {
        lamp.position.set(0, 1, 0);
        lamp.groundColor.set(0xe5dfe8).multiply(lamp.color);
        lamp.intensity = 1.32 * gain;
      } else if (lamp === active[0]) {
        lamp.position.set(x, Math.sin(e), Math.cos(a) * Math.cos(e));
        lamp.intensity = 1.28 * gain;
      } else {
        lamp.position.set(-x, 0.6, -1);
        lamp.intensity = 0.55 * gain;
      }
    }
  }
  /** Keep references to deleted lights so undo preserves selection IDs and defaults. */
  function snapshot() {
    return {
      auto: settings.auto,
      controls: settings.auto ? { ...saved } : {
        brightness: settings.brightness, warmth: settings.warmth,
        azimuth: settings.azimuth, elevation: settings.elevation,
      },
      initialized,
      sources: lamps.value.map(lamp => ({
        id: lamp.uuid, source: () => lamp, position: lamp.position.toArray(),
        intensity: lamp.intensity, color: lamp.color.toArray(), muted: unmuted.get(lamp),
        ground: lamp instanceof HemisphereLight ? lamp.groundColor.toArray() : undefined,
        excluded: excluded.has(lamp.uuid),
      })),
    };
  }
  function restore(state: ReturnType<typeof snapshot>) {
    settings.auto = state.auto;
    initialized = state.initialized;
    Object.assign(saved, state.controls);
    if (!state.auto) loadControls(state.controls);
    for (const lamp of lamps.value) if (!state.sources.some(item => item.id === lamp.uuid)) remove(lamp);
    excluded.clear();
    lamps.value = state.sources.map(item => {
      const lamp = item.source();
      if (!lamp.parent) scene.add(lamp);
      lamp.visible = !state.auto;
      lamp.position.fromArray(item.position);
      lamp.intensity = item.intensity;
      lamp.color.fromArray(item.color);
      if (item.ground && lamp instanceof HemisphereLight) lamp.groundColor.fromArray(item.ground);
      if (item.muted === undefined) unmuted.delete(lamp);
      else unmuted.set(lamp, item.muted);
      if (item.excluded) excluded.add(item.id);
      return lamp;
    });
  }
  return { snapshot, restore, settings, update, reset, lamps, automatic, manual, excluded, include, includeAll, setIntensity, add, remove, restoreManual };
}
