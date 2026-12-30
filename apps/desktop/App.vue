<script setup lang="ts" vapor>
import { formatAngle, roundAngle } from "./angles";
import GroupNumber from "./GroupNumber.vue";
import CameraParameters from "./CameraParameters.vue";
import SceneEditor from "./SceneEditor.vue";
import MarkerDialog from "./MarkerDialog.vue";
import AssetCredits from "./AssetCredits.vue";
import ResetButton from "./ResetButton.vue";
import PlacementField from "./PlacementField.vue";
import { poseNames, expressionNames } from "./presets";
import { photoURL } from "./photos";
import { computed, h, ref } from "vue";
import {
  NSpin,
  NScrollbar,
  NButton,
  NButtonGroup,
  NDropdown,
  NSwitch,
  NCheckbox,
  NDrawer,
  NDrawerContent,
  NImage,
  NImageGroup,
  NEmpty,
  NConfigProvider,
  NSelect,
  NRadio,
  NRadioGroup,
  NRadioButton,
  darkTheme,
} from "naive-ui";
import { useStudio } from "./studio";
const {
  character,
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
  light,
  quality,
  device,
  devices,
  wall,
  size,
  tool,
  showGround,
  depth,
  setDepth,
  depthLimit,
  offset,
  setOffset,
  axes,
  angles,
  setAngle,
  mode,
  toggleTracking,
  toggleLock,
  reset,

  guest,
  configure,
  toggleCamera,
  photos,
  saving,
  unavailable,
  refresh,
  supported,
  sony,
  optics,
  connectSony,
  direct,
  exposureError,
  phase,
  delay,
  remaining,
  attempt,
  failed,
  reviewing,
  next,
  resume,
  save,
  capture,
  modelName,
  builtin,
  restoreBuiltin,
  importModel,
  recentModels,
  selectModel,
} = useStudio();
const aboutOpen = ref(false);
const historyOpen = ref(false);
const menuPhoto = ref("");
const pendingAction = ref("");
const exportMessage = ref("");
const exportOptions = [
  { label: "下载", key: "photo" },
  { label: "下载（无模型）", key: "raw" },
  { type: "divider" as const, key: "divider" },
  { label: "打开 GLB", key: "open-glb" },
  { label: "打开 glTF", key: "open-gltf" },
  {
    label: /Mac/i.test(navigator.platform)
      ? "在 Finder 中显示项目文件"
      : "在文件资源管理器中显示项目文件",
    key: "reveal",
  },
  { type: "divider" as const, key: "exports" },
  { label: "3D 场景 · GLB", key: "glb" },
  { label: "3D 场景 · glTF", key: "gltf" },
  { label: "完整工程 · ZIP（含模型源文件）", key: "zip" },
];
/** Keep the current menu visible when Naive UI requests close after selection. */
function showActions(photo: string, show: boolean) {
  if (pendingAction.value) return;
  if (show) {
    menuPhoto.value = photo;
    exportMessage.value = "";
  } else if (menuPhoto.value === photo) menuPhoto.value = "";
}
/** Reserve space for the active row's spinner so the menu never shifts. */
function actionLabel(option: { key: string; label: string }) {
  const active = pendingAction.value === option.key;
  return h("span", { class: "photo-action", "aria-busy": active }, [
    option.label,
    active ? h(NSpin, { size: 14 }) : null,
  ]);
}
/** Let successful actions and cancelled dialogs finish silently. */
async function saveScene(photo: string, format: import("./sceneExport").Output) {
  if (pendingAction.value) return;
  pendingAction.value = format;
  menuPhoto.value = photo;
  exportMessage.value = "";
  try {
    const { exportShot } = await import("./sceneExport");
    await exportShot(photo, format);
  } catch (error) {
    exportMessage.value = error instanceof Error ? error.message : "操作失败";
  } finally {
    menuPhoto.value = "";
    pendingAction.value = "";
  }
}
const { pose, expression, idle, available } = character;
const hair = character.hair.settings;
const { active } = guest;
const file = ref<HTMLInputElement>();
/** Exclude camera connection time from the model loading indicator. */
const modelLoading = computed(() => !ready.value || (busy.value && !connecting.value));
const menuTheme = {
  color: "#16232e",
  borderRadius: "8px",
  optionHeightSmall: "34px",
  optionHeightMedium: "34px",
  optionTextColor: "#edfaff",
  optionColorActive: "#1c403f",
  optionTextColorActive: "#78f2d7",
  groupHeaderTextColor: "#b6c8d6",
};
const activeModelKey = computed(() => builtin.value ? "builtin" : recentModels.value[0]?.key ?? null);
const importOptions = computed(() => [
  ...(recentModels.value.length
    ? [{ type: "group" as const, key: "recent", label: "最近使用", children: recentModels.value }]
    : []),
]);
const modelOptions = computed(() => [
  { key: "builtin", label: "内置模型", disabled: builtin.value },
  { key: "new", label: "导入新模型…" },
  ...importOptions.value,
]);
/** Share model switching between the idle controls and the live preview. */
function chooseModel(key: string) {
  if (busy.value || !ready.value || mode.value === "locked") return;
  if (key === "builtin") return restoreBuiltin();
  if (key === "new") return file.value?.click();
  return selectModel(key);
}
const motionFile = ref<HTMLInputElement>();
const { names: motionNames, message: motionMessage, importFiles } = character.library;
const motionOptions = computed(() =>
  [...poseNames, ...motionNames.value].map((name) => ({ label: name, value: name })),
);
const expressionOptions = expressionNames.map((name) => ({ label: name, value: name }));
const editingModel = ref(true);
const { lamps, automatic, excluded, include, includeAll } = editor.lighting;
const groupSources = computed(() => light.auto ? automatic : lamps.value);
const groupCount = computed(() => groupSources.value.length - (light.auto ? 0 : excluded.size));
const groupDisabled = computed(() => light.auto || groupCount.value === 0);
const lightFields = [
  { key: "brightness", label: "亮度", min: 0, max: 10, step: 0.01 },
  { key: "warmth", label: "色温", min: -100, max: 100, step: 1 },
  { key: "azimuth", label: "水平旋转", min: -90, max: 90, step: 0.1 },
  { key: "elevation", label: "俯仰角", min: -60, max: 90, step: 0.1 },
] as const;
const resolutions = [
  { label: "预览 HD · 1280 宽", value: 1280 },
  { label: "预览 Full HD · 1920 宽", value: 1920 },
  { label: "预览 低负载 · 640 宽", value: 640 },
];
/** Keep the shutter and its explanation in sync as camera readiness changes. */
const captureBlock = computed(() => {
  if (saving.value) return "正在保存照片…";
  if (!ready.value || busy.value) return "正在准备拍摄…";
  if (!live.value) return "";
  if (sony.value && direct.value && !optics.connected) return "请在相机设置中连接索尼相机";
  if (!tracked.value) return mode.value === "scan" ? "请对准标记，或暂停定位" : "等待视频恢复";
  return "";
});

const controlSize = {
  heightTiny: "28px", heightSmall: "28px", heightMedium: "28px", heightLarge: "28px",
  fontSizeTiny: "13px", fontSizeSmall: "13px", fontSizeMedium: "13px", fontSizeLarge: "13px",
};
const theme = {
  Button: {
    ...controlSize,
    borderRadiusTiny: "5px", borderRadiusSmall: "5px", borderRadiusMedium: "5px", borderRadiusLarge: "5px",
    color: "#1b2b36", colorHover: "#28424a",
  },
  ColorPicker: { ...controlSize, borderRadius: "5px" },
  Checkbox: {
    fontSizeMedium: "13px", borderRadius: "4px", color: "#1b2b36",
    colorChecked: "#78f2d7", checkMarkColor: "#143b36", border: "1px solid #526978",
  },
  Slider: {
    handleSize: "14px", handleColor: "#edfaff", railColor: "#405463", railColorHover: "#526978",
    fillColor: "#78f2d7", fillColorHover: "#9df8e4",
  },
  Radio: {
    buttonColor: "#1b2b36", buttonColorActive: "#1c403f", buttonTextColorActive: "#78f2d7",
    buttonHeightSmall: "28px", buttonHeightMedium: "28px", buttonHeightLarge: "28px",
    fontSizeSmall: "13px", fontSizeMedium: "13px", fontSizeLarge: "13px", buttonBorderRadius: "5px",
  },
  Switch: {
    railColor: "#405463", railColorActive: "#78f2d7", buttonColor: "#edfaff",
    railHeightMedium: "20px", railWidthMedium: "36px",
    buttonHeightMedium: "16px", buttonWidthMedium: "16px", buttonWidthPressedMedium: "20px",
  },
  Dropdown: {
    ...menuTheme,
    padding: "6px",
    fontSizeSmall: "13px",
    fontSizeMedium: "13px",
    optionTextColorHover: "#9df8e4",
    optionColorHover: "#243b46",
  },
  Select: {
    peers: {
      InternalSelection: { ...controlSize, borderRadius: "5px", color: "#1b2b36", colorActive: "#28424a" },
      InternalSelectMenu: {
        ...menuTheme,
        paddingSmall: "6px",
        paddingMedium: "6px",
        optionFontSizeSmall: "13px",
        optionFontSizeMedium: "13px",
        optionColorPending: "#243b46",
        optionColorActivePending: "#1c403f",
        optionCheckColor: "#78f2d7",
      },
    },
  },
  common: {
    primaryColor: "#78f2d7",
    primaryColorHover: "#9df8e4",
    primaryColorPressed: "#55ceb7",
    borderRadius: "8px",
  },
};
</script>
<template>
  <NConfigProvider :theme="darkTheme" :theme-overrides="theme">
    <div class="studio" :class="{ live, editing }">
      <header>
        <strong>MikuMikuFrame</strong>
        <NButton id="scene-editor" :disabled="!ready || busy || mode === 'locked' || phase !== 'live'"
          :title="mode === 'locked' ? '请先解锁构图' : undefined"
          :type="editing ? 'primary' : 'default'" @click="editing = !editing">
          {{ editing ? "返回拍摄" : "场景编辑" }}
        </NButton>
        <NButton id="about" quaternary :disabled="phase !== 'live'" @click="aboutOpen = true">
          关于
        </NButton>
        <NButton
          id="history"
          :disabled="phase === 'countdown'"
          @click="
            historyOpen = true;
            refresh();
          "
          >拍摄历史 · {{ photos.length }}</NButton
        >
        <NButton
          v-if="live"
          id="guest"
          :disabled="phase !== 'live'"
          :type="active ? 'primary' : 'default'"
          @click="active ? guest.close() : guest.open()"
          >{{ active ? "关闭副屏" : "开启副屏" }}</NButton
        >
      </header>
      <main :class="mode" :inert="phase !== 'live'" ref="stage">
        <SceneEditor v-if="editing" :editor="editor" :model-name="modelName" @model-selected="editingModel = $event" />
        <div
          class="preview-tools"
          v-show="!editing && phase === 'live'"
          role="group"
          aria-label="预览设置"
        >
          <NSelect
            size="small"
            id="preview-quality"
            aria-label="预览清晰度"
            :options="resolutions"
            v-model:value="quality"
            :disabled="busy"
          />
        </div>
        <div class="countdown" v-if="remaining">{{ remaining }}</div>
        <span v-if="reviewing" class="proof">成片预览 · 第 {{ attempt }} 张</span>
      </main>
      <aside class="controls" v-show="phase === 'live'" :inert="!ready" :aria-disabled="!ready">
        <NScrollbar class="settings-scroll" container-class="settings">
          <section class="camera-controls">
            <div class="camera-header"><h2>相机</h2><small v-if="live">{{ signal }}</small></div>
            <div class="camera-row">
                <NSelect
                  id="devices"
                  aria-label="选择相机" placeholder="请选择相机"
                  :options="devices"
                  :value="device"
                  :disabled="busy"
                  @update:value="configure($event)"
                />
                <NButton v-if="!live"
                    id="openCam"
                    type="primary"
                    :loading="connecting"
                    :disabled="busy || !ready || device === null || !devices.length"
                    @click="toggleCamera"
                  >
                    <template #icon>
                      <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none"
                        stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
                        <path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                    </template>
                    {{ connecting ? "连接中…" : "连接相机" }}
                  </NButton>
                <NButton v-else id="stopCam" secondary type="primary"
                  :disabled="busy" @click="toggleCamera">断开相机</NButton>
            </div>
            <small v-if="!devices.length && !busy" role="status">请连接相机并检查系统相机权限</small>
            <div v-if="!live" class="camera-header">镜头</div>
            <div v-else id="optics" class="lens-fields">
              <div class="camera-header">镜头</div>
              <small v-if="optics.deviceAngle !== null">设备水平视角 {{ formatAngle(optics.deviceAngle) }}</small>
              <small v-if="optics.deviceEV !== null">设备曝光补偿 {{ optics.deviceEV }} EV</small>
              <small v-if="optics.temperature !== null">设备色温 {{ optics.temperature }} K</small>
              <small v-if="optics.zoom !== null">设备变焦值 {{ optics.zoom }}</small>
              <template v-if="sony">
                <small v-if="optics.connected">Sony SDK · 已连接</small>
                <small v-else-if="optics.connection.startsWith('连接失败')" role="alert">未连接 · {{ optics.connection }}</small>
                <NButton
                  id="connect-sony"
                  v-if="!optics.connected"
                  :loading="optics.connecting"
                  @click="connectSony"
                  >连接索尼 USB 相机</NButton
                >
                <small v-else>焦距 {{ optics.focal ? optics.focal + " mm" : "未回传" }}</small>
                <GroupNumber v-if="optics.connected" id="sensor-width" label="有效成像宽度" unit="mm"
                  :empty="optics.width === null" :value="optics.width ?? 1" :min="1" :max="100"
                  :step="0.1" :precision="2" :disabled="busy"
                  @change="optics.width = $event" @clear="optics.width = null" />
                <small v-if="optics.focal && !optics.width"
                  >请填写当前视频裁切后的传感器宽度（mm），才能跟随焦距。</small
                >
              </template>
              <label class="form-row long-label">优先使用设备参数<NSwitch v-model:value="optics.auto" /></label>
            </div>
            <CameraParameters :key="String(live)" :editor="editor" :locked="mode === 'locked' || busy" />
                <label class="form-row" v-if="live && supported && (!sony || optics.connected || direct)"
                  >{{ sony ? "索尼快门" : "外部快门" }}<NSwitch id="direct" v-model:value="direct"
                /></label>
                <small v-if="direct">相机原片与预览须使用相同画幅和取景</small>
                <small v-if="exposureError">未能合成原片，请检查快门连接、存储与画幅</small>
          </section>
          <section v-show="!editing || editingModel">
            <details open>
              <summary>
                <h2>角色</h2>
                <span v-if="modelLoading" class="model-loading" role="status">
                  <NSpin :size="14" />加载中…
                </span>
                <small v-else id="current-model" :title="modelName">{{ modelName }}</small>
              </summary>
              <div class="fields">
                <div class="model-actions" v-show="!editing" v-if="!live" :inert="mode === 'locked'">
                  <NButton
                    id="builtin"
                    size="small"
                    :disabled="builtin || busy || !ready"
                    @click="restoreBuiltin"
                    :aria-pressed="builtin"
                  >
                    <template #icon>
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 20V12m-9-5 9 5 9-5" />
                      </svg>
                    </template>
                    内置模型
                  </NButton>
                  <NButtonGroup size="small">
                    <NButton type="primary" secondary :disabled="busy || !ready" @click="file?.click()">
                      <template #icon>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" />
                        </svg>
                      </template>
                      导入新模型
                    </NButton>
                    <NDropdown
                      trigger="click"
                      placement="bottom-end"
                      :disabled="busy || !ready || !recentModels.length"
                      :options="importOptions"
                      :value="activeModelKey"
                      :scrollable="true"
                      :style="{ maxHeight: '300px', width: 'clamp(246px, 23vw, 302px)' }"
                      @select="chooseModel"
                    >
                      <NButton
                        id="model-history" type="primary" secondary
                        aria-label="历史模型"
                        :title="recentModels.length ? '历史模型' : '暂无最近使用的模型'"
                        :disabled="busy || !ready || !recentModels.length"
                      >
                        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                          <path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6" />
                        </svg>
                      </NButton>
                    </NDropdown>
                  </NButtonGroup>
                </div>
                <div v-show="!editing" class="row" v-else>
                  <NDropdown
                    trigger="click"
                    placement="bottom-end"
                    :options="modelOptions"
                    :value="activeModelKey"
                    :disabled="busy || mode === 'locked'"
                    scrollable
                    :style="{ maxHeight: '300px', width: 'clamp(246px, 23vw, 302px)' }"
                    @select="chooseModel"
                  >
                    <NButton id="live-model" :loading="modelLoading" :disabled="busy || mode === 'locked'" :title="modelName"
                      >换模型 ▾</NButton
                    >
                  </NDropdown>
                </div>
                <template v-if="available">
                  <div class="character-field motion-field">
                    动作
                    <NSelect
                      id="motions"
                      aria-label="角色动作"
                      filterable
                      v-model:value="pose"
                      :options="motionOptions"
                      :disabled="busy"
                    />
                    <NButton secondary size="small" :disabled="busy" title="导入动作" aria-label="导入动作"
                      @click="motionFile?.click()">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" />
                      </svg>
                    </NButton>
                  </div>
                  <label class="character-field"
                    >表情
                    <NSelect
                      id="expressions"
                      aria-label="角色表情"
                      v-model:value="expression"
                      :options="expressionOptions"
                      :disabled="busy"
                    />
                  </label>
                  <label class="form-row">待机动画
                    <NSwitch id="idle" v-model:value="idle" :disabled="busy" />
                  </label>
                  <small v-if="motionMessage" role="alert">{{ motionMessage }}</small>
                </template>
              </div>
            </details>
          </section>
          <div id="editor-inspector" v-show="editing && !editingModel"></div>
          <section>
            <details>
              <summary id="lighting">
                <h2>场景</h2>
                <span class="auto-toggle" @click.stop.prevent>
                  自动光照
                  <NSwitch id="auto-light" aria-label="自动光照" v-model:value="light.auto" />
                </span>
              </summary>
              <div class="fields">
                <fieldset class="light-group">
                  <legend>灯组调整</legend>
                  <div class="group-members">
                    <NCheckbox id="all-lamps" :checked="groupCount > 0 && groupCount === groupSources.length"
                      :indeterminate="groupCount > 0 && groupCount < groupSources.length"
                      :disabled="light.auto || !groupSources.length" @update:checked="includeAll">
                      所有光源
                    </NCheckbox>
                    <small>{{ groupCount }} / {{ groupSources.length }}</small>
                  </div>
                  <div class="lamp-checks">
                    <NCheckbox v-for="source in groupSources" :key="source.uuid"
                      :checked="!excluded.has(source.uuid)" :disabled="light.auto"
                      @update:checked="include(source, $event)">{{ source.name }}</NCheckbox>
                  </div>
                  <div class="numeric-grid">
                    <GroupNumber v-for="field in lightFields" :key="field.key"
                      :unit="field.key === 'azimuth' || field.key === 'elevation' ? '°' : ''"
                      :id="'group-' + field.key" :label="field.label" :min="field.min"
                      :max="field.max" :step="field.step" :disabled="groupDisabled"
                      :value="field.key === 'brightness' ? light.brightness / 100 : light[field.key]"
                      @change="light[field.key] = field.key === 'brightness' ? Math.round($event * 100) : $event" />
                  </div>
                </fieldset>
                <fieldset v-if="hair.available" class="light-group">
                  <legend>头发物理</legend>
                  <label class="form-row">物理模拟<NSwitch id="hair-enabled" v-model:value="hair.enabled" /></label>
                  <div class="numeric-grid">
                    <GroupNumber label="重力倍率" :value="hair.gravity" :disabled="!hair.enabled"
                      :min="0" :max="3" :step="0.01" @change="hair.gravity = $event" />
                    <GroupNumber label="摆动强度" :value="hair.swing" :disabled="!hair.enabled"
                      :min="0" :max="1" :step="0.01" @change="hair.swing = $event" />
                  </div>
                  <label v-if="editing" class="form-row">碰撞体
                    <NSwitch id="hair-debug" v-model:value="hair.debug" :disabled="!hair.enabled" />
                  </label>
                  <NButton :disabled="!hair.enabled" @click="hair.revision++">重置物理状态</NButton>
                </fieldset>
                <small v-if="light.auto">{{ live ? "根据画面自动匹配光照" : "连接相机后自动匹配，关闭开关可手动调光" }}</small>
                <NButton v-else @click="editor.lighting.restoreManual()">恢复默认三灯</NButton>
              </div>
            </details>
          </section>
          <section id="placement-panel">
            <details open>
              <summary>
                <h2>调整</h2>
                <small>{{ mode === 'locked' ? '已锁定' : mode === 'scan' ? (tracked ? '跟随标记' : '寻找标记') : '定位已暂停' }}</small>
              </summary>
              <div class="fields">
                <NButton id="tracking" type="primary" secondary
                  :disabled="!live || busy || mode === 'locked'"
                  :title="!live ? '请先连接相机' : mode === 'locked' ? '请先解锁构图' : undefined"
                  @click="toggleTracking">
                  <template #icon>
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                      <path :d="mode === 'scan' ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 3l15 9-15 9z'" />
                    </svg>
                  </template>
                  {{ mode === 'scan' ? '暂停定位' : '跟随标记' }}
                </NButton>
                <div class="marker-plane">
                  <span>标记平面</span>
                  <NRadioGroup v-model:value="wall" :disabled="mode !== 'scan'" aria-label="标记平面">
                    <NRadio :value="false">地面</NRadio>
                    <NRadio :value="true">墙面</NRadio>
                  </NRadioGroup>
                </div>
                <MarkerDialog />
                <small>预览区控制模式</small>
                <NRadioGroup class="transform-tools" :disabled="mode !== 'edit'" v-model:value="tool" aria-label="预览区控制模式">
                  <NRadioButton value="translate" aria-keyshortcuts="G">移动 <kbd>G</kbd></NRadioButton>
                  <NRadioButton value="rotate" aria-keyshortcuts="R">旋转 <kbd>R</kbd></NRadioButton>
                  <NRadioButton value="scale" aria-keyshortcuts="S">缩放 <kbd>S</kbd></NRadioButton>
                </NRadioGroup>
                <label class="form-row" v-show="!editing">地面网格
                  <NSwitch id="ground-grid" v-model:value="showGround" aria-label="地面网格"
                    :disabled="mode === 'scan'" />
                </label>
                <div class="parameter-heading">
                  <span>缩放</span>
                  <ResetButton id="reset-scale" label="重置缩放" :disabled="mode === 'locked'"
                    @click="reset('scale')" />
                  <PlacementField
                    id="model-size"
                    label="大小"
                    :value="size"
                    unit="%"
                    :min="5"
                    :max="500"
                    :disabled="mode === 'locked'"
                    @change="size = $event"
                  />
                </div>
                <div class="parameter-heading">
                  <span>移动</span>
                  <ResetButton id="reset-translate" label="重置移动" :disabled="mode !== 'edit'"
                    @click="reset('translate')" />
                  <PlacementField
                    v-for="axis in (['x', 'y'] as const)"
                    :key="axis"
                    :id="'move-' + axis"
                    :label="axis.toUpperCase()"
                    :value="Number(offset[axis].toFixed(1))"
                    :min="-Math.max(200, Math.ceil(Math.abs(offset[axis])))"
                    :max="Math.max(200, Math.ceil(Math.abs(offset[axis])))"
                    :disabled="mode !== 'edit'"
                    @change="setOffset(axis, $event)"
                  />
                  <PlacementField
                    id="move-z"
                    label="Z"
                    :value="Number(depth.toFixed(1))"
                    :min="-depthLimit"
                    :max="depthLimit"
                    :disabled="mode !== 'edit'"
                    @change="setDepth"
                  />
                </div>
                <div class="parameter-heading">
                  <span>旋转</span>
                  <ResetButton id="reset-rotate" label="重置旋转" :disabled="mode !== 'edit'"
                    @click="reset('rotate')" />
                  <PlacementField
                    v-for="axis in axes"
                    :key="axis"
                    :id="'rotate-' + axis"
                    :label="axis.toUpperCase()"
                    :value="roundAngle(angles[axis])"
                    unit="°"
                    :min="-180"
                    :max="180"
                    :disabled="mode !== 'edit'"
                    @change="setAngle(axis, $event)"
                  />
                </div>
                <div class="row adjustment-actions">
                  <NButton id="reset" :disabled="mode !== 'edit'" title="恢复初始大小、位置和旋转角度"
                    @click="reset()">
                    <template #icon>
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 4v6h6M3.5 10a8.5 8.5 0 1 1 1.7 7.5" />
                      </svg>
                    </template>
                    重置全部
                  </NButton>
                  <NButton v-show="!editing" id="lock" type="primary" :disabled="mode === 'scan'" @click="toggleLock">
                    <template #icon>
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="4" y="10" width="16" height="11" rx="2" />
                        <path :d="mode === 'locked' ? 'M7 10V7a5 5 0 0 1 10 0' : 'M7 10V7a5 5 0 0 1 10 0v3'" />
                        <path d="M12 14v3" />
                      </svg>
                    </template>
                    {{ mode === "locked" ? "解锁" : "锁定" }}
                  </NButton>
                </div>
              </div>
            </details>
          </section>
        </NScrollbar>
        <input
          ref="motionFile"
          id="motion-file"
          hidden
          type="file"
          accept=".vmd,.vpd"
          multiple
          @change="importFiles"
        />

        <div v-show="!editing" class="capture">
          <label>倒计时
            <NRadioGroup v-model:value="delay" size="small" aria-label="倒计时">
              <NRadioButton v-for="n in [0, 3, 5]" :key="n" :value="n">{{
                n ? n + " 秒" : "即时"
              }}</NRadioButton>
            </NRadioGroup>
          </label>
          <small v-show="captureBlock" id="readiness" role="status">{{ captureBlock }}</small>
          <NButton id="shot" type="primary" size="large" :loading="saving"
            aria-describedby="readiness" :disabled="!!captureBlock" @click="capture"
          >拍摄 AR 照片</NButton>
        </div>
      </aside>
      <aside v-if="phase !== 'live'" class="session">
        <template v-if="reviewing">
          <h2>{{ saving ? "正在保存…" : failed ? "照片未保存" : "已保存到拍摄历史" }}</h2>
          <small>{{
            failed
              ? "请检查磁盘空间与权限，重试可保留当前画面。"
              : "重拍会保留已有照片。下一轮沿用当前机位与构图。"
          }}</small>
          <NButton v-if="failed" type="warning" secondary @click="save">重试保存</NButton>
          <NButton id="retake" :disabled="saving" @click="capture">{{
            delay ? "重拍 · " + delay + " 秒" : "立即重拍"
          }}</NButton>
          <NButton id="next" type="primary" size="large" :disabled="saving" @click="next"
            >下一轮拍摄</NButton
          >
        </template>
        <template v-else>
          <h2>{{ phase === "exposing" ? "正在生成照片…" : "准备拍摄" }}</h2>
          <small>{{ live ? "请看镜头，保持姿势" : "将拍摄当前布景" }}</small>
          <NButton id="cancel" @click="resume">取消拍摄</NButton>
        </template>
      </aside>
      <input ref="file" hidden type="file" accept=".vrm,.zip,.glb" @change="importModel" />
      <footer>
        <output v-if="editing" class="editor-shortcuts" aria-label="场景编辑快捷键">
          <template v-if="editor.transforming.value">
            <span v-if="editor.transforming.value !== 'scale'"><kbd>X/Y/Z</kbd>约束轴</span>
            <span><kbd>Shift</kbd>精细调整</span>
            <span><kbd>左键</kbd>确认</span>
            <span><kbd>右键</kbd>取消</span>
          </template>
          <template v-else-if="editor.walking.value">
            <span><kbd>WASD</kbd> / <kbd>↑↓←→</kbd>移镜</span>
            <span><kbd>Q/E</kbd>下降 / 上升</span>
            <span><kbd>Shift</kbd>加速</span>
            <span><kbd>左键</kbd> / <kbd>右键</kbd> / <kbd>Esc</kbd>退出并保留视角</span>
          </template>
          <template v-else>
            <span><kbd>{{ trackpad ? '中键 / 双指' : '中键' }}</kbd>环绕</span>
            <span><kbd>Shift</kbd> + <kbd>{{ trackpad ? '中键 / 双指' : '中键' }}</kbd>平移</span>
            <span :title="trackpad ? '按住 Ctrl 或 Command 双指滑动也可缩放' : undefined"><kbd>{{ trackpad ? '滚轮 / 捏合' : '滚轮' }}</kbd>缩放</span>
            <span><kbd>Shift</kbd> + <kbd>&#96;</kbd>行走</span>
            <span><kbd>Home</kbd>全景</span>
            <span><kbd>.</kbd>聚焦</span>
          </template>
        </output>
        <output v-else>{{ reviewing ? "成片预览" : phase === "countdown" ? "准备拍摄" : status }}</output
        ><small v-if="live">副屏 · <kbd>F11</kbd> 全屏 / <kbd>Esc</kbd> 关闭</small>
      </footer>
    </div>
    <NDrawer v-model:show="aboutOpen" :width="480">
      <NDrawerContent title="关于 MikuMikuFrame" closable>
        <AssetCredits />
      </NDrawerContent>
    </NDrawer>
    <NDrawer v-model:show="historyOpen" :width="520">
      <NDrawerContent title="拍摄历史" closable>
        <small role="alert" class="history-error" v-if="exportMessage">{{ exportMessage }}</small>
        <NEmpty
          v-if="unavailable || !photos.length"
          :description="unavailable ? '无法读取拍摄历史' : '还没有拍摄记录'"
        />
        <NImageGroup
          ><div class="gallery">
            <figure v-for="photo in photos" :key="photo">
              <NImage
                lazy
                :src="photoURL(photo) + '?thumb'"
                :preview-src="photoURL(photo)"
                alt="查看照片"
              />
              <figcaption>
                {{
                  new Date(Number(photo.slice(0, 13))).toLocaleString("zh-CN", { hour12: false })
                }}
                <NDropdown
                  placement="bottom-end"
                  trigger="click"
                  :options="exportOptions"
                  :show="menuPhoto === photo && historyOpen"
                  @update:show="showActions(photo, $event)"
                  :render-label="actionLabel"
                  @select="saveScene(photo, $event)"
                >
                  <NButton
                    class="export-scene"
                    secondary
                    aria-label="照片操作"
                    title="照片操作"
                    size="small"
                    :disabled="!!pendingAction && menuPhoto !== photo"
                    ><svg
                      width="20"
                      height="16"
                      viewBox="0 0 20 16"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <circle v-for="x in [4, 10, 16]" :key="x" :cx="x" cy="8" r="1.6" /></svg
                  ></NButton>
                </NDropdown>
              </figcaption>
            </figure></div
        ></NImageGroup>
      </NDrawerContent>
    </NDrawer>
  </NConfigProvider>
</template>
