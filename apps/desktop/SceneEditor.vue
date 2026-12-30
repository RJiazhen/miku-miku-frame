<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { Vector3 } from "three";
import { NButton, NDropdown, NColorPicker, NSlider, NSwitch } from "naive-ui";
import GroupNumber from "./GroupNumber.vue";
import type { Lamp } from "./lighting";
import { useEditorHistory } from "./editorHistory";
import { editingField, menuOpen } from "./observerKeys";
import { openViewport, type Editor, type Selection } from "./editorViewport";

const props = defineProps<{ editor: Editor; modelName: string }>();
const emit = defineEmits<{ modelSelected: [value: boolean] }>();
const { placement, walking, live, showGrid, showVideo, lighting } = props.editor;
const { tool, turn, axes } = placement;
const { lamps, settings } = lighting;
const context = shallowRef<{ source: Lamp; x: number; y: number } | null>(null);
/** Open a menu for the clicked source without changing the active group. */
function openMenu(event: MouseEvent, source: Lamp) {
  event.preventDefault();
  context.value = { source, x: event.clientX, y: event.clientY };
}
/** Delete only the menu target, even if another object is selected. */
function deleteTarget() {
  const source = context.value?.source;
  context.value = null;
  if (!source) return;
  if (selected.value === source) select("model");
  lighting.remove(source);
}
const selected = shallowRef<Selection>("model");
const lamp = computed(() => typeof selected.value === "string" ? null : selected.value);
const mounted = ref(false);
const canvas = ref<HTMLCanvasElement>();
const locked = computed(() => lamp.value ? settings.auto : selected.value === "camera" || placement.mode.value !== "edit");
const tools = [
  ["translate", "移动", "G"], ["rotate", "旋转", "R"], ["scale", "缩放", "S"],
] as const;
const views = [["front", "前", "1"], ["right", "右", "3"], ["top", "顶", "7"]] as const;
const revision = ref(0);
const { step, canUndo, canRedo } = useEditorHistory(props.editor, revision, () => {
  if (lamp.value && (!lamp.value.parent || !lamp.value.visible)) select("model");
  else refresh();
});
let viewport: ReturnType<typeof openViewport> | undefined;
type Axis = "x" | "y" | "z";

/** Invalidate the inspector after changes to non-reactive Three.js objects. */
function refresh() {
  revision.value++;
}
/** Read the current lamp position without quantizing the scene. */
function value(axis: Axis) {
  revision.value;
  return Number(lamp.value?.position[axis].toFixed(3));
}
/** Edit a single lamp without changing the controls for the whole group. */
function editLight(color?: string, intensity?: number) {
  const source = lamp.value;
  if (!source || locked.value) return;
  if (color) source.color.set(color);
  if (intensity !== undefined) lighting.setIntensity(source, intensity);
  refresh();
}
/** Add a source in the scene and select it immediately. */
function addLight(point: boolean) {
  select(lighting.add(point, turn.getWorldPosition(new Vector3())));
}
/** Detach handles before disposing the selected source. */
function removeLight() {
  const source = lamp.value;
  if (!source || locked.value) return;
  select("model");
  lighting.remove(source);
}
/** Apply the numeric inspector to the same object as the viewport handles. */
function change(axis: Axis, n: number | null) {
  if (locked.value || !lamp.value || n === null || !Number.isFinite(n)) return;
  lamp.value.position[axis] = n;
  refresh();
}
/** Keep the outliner, picking and handles in sync. */
function select(object: Selection) {
  selected.value = object;
  emit("modelSelected", object === "model");
  viewport?.attach(object);
  refresh();
}
/** Keep the camera from entering scale mode through keyboard shortcuts. */
function syncTool() {
  viewport?.attach(selected.value);
}
watch([tool, live, placement.mode], syncTool);
watch(() => settings.auto, () => {
  if (lamp.value && !lamp.value.visible) select("model");
  context.value = null;
});
// Camera matching runs outside Vue. Refresh the selected light after the rig updates.
watch(lighting.settings, () => {
  if (lamp.value) requestAnimationFrame(refresh);
});
/** Route navigation shortcuts only when no dialog or numeric editor has focus. */
function navigate(event: KeyboardEvent) {
  if (!viewport || event.defaultPrevented || event.isComposing || editingField(event.target) ||
      menuOpen()) return;
  if (props.editor.transforming.value) {
    viewport.transform.key(event);
    event.preventDefault();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "z") {
    if (!walking.value) step(event.shiftKey);
    event.preventDefault();
    return;
  }
  if (event.metaKey) return;
  const code = event.code || (event.key.length === 1 ? "Key" + event.key.toUpperCase() : event.key);
  if (walking.value) {
    if (event.key === "Escape" || event.key === "Enter") viewport.walk(false);
    else viewport.navigation.down(event);
    event.preventDefault();
    return;
  }
  const item = views.find(([, , key]) => code === "Numpad" + key);
  const operation = ({ KeyG: "translate", KeyR: "rotate", KeyS: "scale" } as const)[code as "KeyG" | "KeyR" | "KeyS"];
  if (item) viewport.align(item[0], event.ctrlKey);
  else if (event.ctrlKey) return;
  else if (code === "Backquote" && event.shiftKey) viewport.walk(true);
  else if (event.shiftKey) return;
  else if (operation && !locked.value && (!lamp.value || operation === "translate")) {
    if (event.altKey) {
      if (lamp.value) { lamp.value.position.set(0, 0, 0); refresh(); }
      else placement.reset(operation);
    } else viewport.transform.begin(operation, lamp.value ?? turn);
  } else if (event.altKey) return;
  else if (event.key === "Delete" && lamp.value) removeLight();
  else if (event.key === "Escape") viewport.cancelDrag();
  else if (event.key === "Home") viewport.home();
  else if (code === "NumpadDecimal") viewport.focus();
  else return;
  event.preventDefault();
}
onMounted(() => {
  mounted.value = true;
  emit("modelSelected", true);
  viewport = openViewport(props.editor, canvas.value!, select, refresh, openMenu);
  props.editor.draw = viewport.render;
  window.addEventListener("keydown", navigate);
});
onUnmounted(() => {
  window.removeEventListener("keydown", navigate);
  props.editor.draw = undefined;
  viewport?.dispose();
});
</script>

<template>
  <div class="workspace-3d">
    <nav aria-label="场景对象">
      <h2>场景集合</h2>
      <button id="select-model" :aria-pressed="selected === 'model'" @click="select('model')">
        <svg viewBox="0 0 24 24"><path d="M3 4h18L12 21Z"/><circle cx="12" cy="11" r="2"/></svg>
        <span :title="modelName">{{ modelName }}</span>
      </button>
      <button id="select-camera" :aria-pressed="selected === 'camera'" @click="select('camera')">
        <svg viewBox="0 0 24 24"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-4v12l-6-4"/></svg>
        拍摄相机
      </button>
      <button id="video-plane" :disabled="!live" :aria-pressed="live && showVideo"
        :title="live ? '切换相机画面平面' : '连接相机后可用'" @click="showVideo = !showVideo">
        <svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="1"/><path d="m3 17 6-6 4 4 3-3 6 6"/></svg>
        相机画面
      </button>
      <h2>自动光照 <small>{{ settings.auto ? "启用" : "停用" }}</small></h2>
      <button v-for="source in lighting.automatic" :key="source.uuid" class="auto-lamp"
        :disabled="!settings.auto" :aria-pressed="selected === source" @click="select(source)">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></svg>
        {{ source.name }}
      </button>
      <h2>手动光源 <small>{{ settings.auto ? "停用" : "启用" }}</small></h2>
      <button v-for="source in lamps" :key="source.uuid" class="lamp-item"
        :aria-pressed="selected === source" :aria-disabled="settings.auto"
        @contextmenu.prevent="openMenu($event, source)" @click="!settings.auto && select(source)">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></svg>
        <span>{{ source.name }}</span>
      </button>
      <button id="sync-lamps" title="用最近一次自动光照覆盖手动三灯，保留新增光源并启用手动组"
        @click="lighting.restoreManual(true); refresh()">从自动光照同步</button>
      <button id="add-point" @click="addLight(true)">＋ 点光源</button>
      <button id="add-sun" @click="addLight(false)">＋ 平行光</button>
      <button v-if="lighting.manual.some((item) => !lamps.includes(item))" @click="lighting.restoreManual()">恢复默认三灯</button>
      <NDropdown v-if="context" trigger="manual" :show="true" :x="context.x" :y="context.y"
        :options="[{ label: '删除光源', key: 'delete' }]" @clickoutside="context = null"
        @select="deleteTarget" />
      <h2>视口叠加层</h2>
      <label><NSwitch id="world-grid" aria-label="世界网格" v-model:value="showGrid" />世界网格</label>
    </nav>
    <div class="viewport">
      <div class="viewbar">
        <button id="undo" aria-label="撤销" title="撤销 (Ctrl / ⌘ + Z)" :disabled="!canUndo || walking" @click="step(false)">↶</button>
        <button id="redo" aria-label="重做" title="重做 (Ctrl / ⌘ + Shift + Z)" :disabled="!canRedo || walking" @click="step(true)">↷</button>
        <b>{{ walking ? "行走导航" : "用户透视" }}</b>
        <button title="行走导航 (Shift + 反引号)" :aria-pressed="walking" @click="viewport?.walk(!walking)">行走</button>
        <button v-for="[key, label, shortcut] in views" :key="key" :title="'小键盘 ' + shortcut"
          @click="viewport?.align(key)">{{ label }}</button>
        <button title="查看全景 (Home)" @click="viewport?.home()">全景</button>
        <button title="聚焦所选对象 (数字键盘 .)" @click="viewport?.focus()">聚焦</button>
      </div>
      <canvas ref="canvas" id="observer" tabindex="-1" aria-label="三维编辑视口"></canvas>
      <span class="camera-label">拍摄预览</span>
      <div class="toolstrip">
        <button v-for="[key, label, shortcut] in tools" :key="key" :aria-pressed="tool === key"
          :disabled="locked || (!!lamp && key !== 'translate')" @click="tool = key">
          {{ label }} <kbd>{{ shortcut }}</kbd>
        </button>
      </div>
    </div>
    <Teleport v-if="mounted && lamp" to="#editor-inspector">
      <section class="inspector" :data-revision="revision">
        <details open>
          <summary><h2>光源</h2><small>{{ lamp?.name }}</small></summary>
          <div class="fields">

              <label class="form-row">颜色
                <NColorPicker :disabled="locked" :show-alpha="false" :modes="['hex']" :value="'#' + lamp.color.getHexString()"
                  @update:value="editLight($event)" />
              </label>
              <GroupNumber id="lamp-power" label="强度" :disabled="locked" :value="lamp.intensity"
                :min="0" :max="Infinity" :step="0.1" :precision="2" @change="editLight(undefined, $event)" />
              <NSlider :disabled="locked" aria-label="光源强度" :value="lamp.intensity" :min="0"
                :max="Math.max(20, lamp.intensity)" :step="0.1" @update:value="editLight(undefined, $event)" />
              <small v-if="lamp.type !== 'PointLight'">位置决定光照方向，参照点为场景原点。</small>
            <small v-if="locked">自动光照控制中</small>
            <div class="property">
              <b>位置</b>
              <div v-for="axis in axes" :key="axis" class="lamp-axis" :class="axis">
                <GroupNumber :id="'lamp-' + axis" :label="axis.toUpperCase()" :disabled="locked"
                  :precision="3" :step="0.01" :min="-Infinity" :max="Infinity"
                  :value="value(axis)" @change="change(axis, $event)" />
                <NSlider :aria-label="'光源位置' + axis.toUpperCase()"
                  :disabled="locked" :step="0.01" :value="value(axis)"
                  :min="Math.min(-10, Math.floor(lamp.position[axis]))"
                  :max="Math.max(10, Math.ceil(lamp.position[axis]))"
                  @update:value="change(axis, $event)" />
              </div>
            </div>
            <NButton v-if="!locked" id="remove-lamp" secondary type="error" @click="removeLight">删除光源</NButton>
          </div>
        </details>
      </section>
    </Teleport>
  </div>
</template>

<style scoped>
.workspace-3d {
  display: grid;
  position: absolute;
  inset: 0;
  grid-template-columns: clamp(154px, 17vw, 242px) minmax(0, 1fr);
  gap: 1px;
  background: #111318;
  font-size: 13px;
  color: #e3e6ea;
}
nav { background: #24272d; overflow: auto; padding: 0 10px 12px; }
nav h2, .viewbar { background: #34373e; font-size: 13px; font-weight: 500; line-height: 34px; }
nav h2 { margin: 0 -10px 8px; padding-inline: 12px; }
nav h2:not(:first-child) { margin-top: 18px; }
nav span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button {
  display: flex; align-items: center; gap: 7px; border: 0; border-radius: 5px;
  color: inherit; background: transparent; height: 28px; padding: 0 8px;
  font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap;
}
button:hover { background: #484c54; }
button[aria-pressed="true"] { background: #365f8c; color: white; }
button:disabled { opacity: .45; cursor: default; }
nav label { justify-content: start; gap: 6px; }
nav h2 small { float: right; color: var(--muted); }
.lamp-item[aria-disabled="true"] { opacity: .45; cursor: default; }
nav button { width: 100%; }
svg { width: 16px; flex: none; fill: none; stroke: #f4ab61; stroke-width: 1.7; }
.viewport { min-width: 0; min-height: 0; position: relative; }
.viewport canvas { inset: 34px 0 0; width: 100% !important; height: calc(100% - 34px) !important; }
.viewbar { display: flex; align-items: center; padding: 0 8px; height: 34px; gap: 3px; }
.viewbar b { margin-right: auto; white-space: nowrap; }
.viewbar { overflow-x:auto; white-space:nowrap; }
.viewbar button { padding-inline:5px; }
#undo, #redo { font-size:18px; }
.camera-label { position: absolute; top: 54px; right: 18px; z-index: 3; color: white; background: #111a23cc; padding: 2px 6px; font-size: 11px; pointer-events: none; }
.toolstrip { position: absolute; top: 46px; left: 8px; padding: 3px; background: #212329df; border-radius: 6px; }

.property { display: grid; gap: 5px; margin-block: 12px; }
.property .lamp-axis { display:grid; grid-template-columns: 130px minmax(0, 1fr); gap:8px; align-items:center; }
.lamp-axis .group-number { --field-label: 16px; grid-template-columns:21px 106px; }
.lamp-axis :deep(.unit) { display:none; }
.x { color: #ff848e; }
.y { color: #a9d579; }
.z { color: #83b4ff; }
</style>
