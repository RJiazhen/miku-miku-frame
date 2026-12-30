<script setup lang="ts">
import { computed } from "vue";
import { MathUtils } from "three";
import { NButton } from "naive-ui";
import { roundAngle } from "./angles";
import ResetButton from "./ResetButton.vue";
import GroupNumber from "./GroupNumber.vue";
import { verticalFov } from "./optics";
import type { Editor } from "./editorViewport";

const props = defineProps<{ editor: Editor; locked: boolean }>();
const { camera, live, optics, color } = props.editor;
const vertical = props.editor.vertical;
const horizontal = computed(() => live.value ? optics.horizontal :
  MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(vertical.value) / 2) * camera.aspect)));
const focal = computed(() => 18 / Math.tan(MathUtils.degToRad(horizontal.value) / 2));
const fixed = computed(() => props.locked || (live.value && optics.source !== "手动"));
const deviceEV = computed(() => live.value && optics.auto ? optics.deviceEV : null);
const deviceTemp = computed(() => live.value && optics.auto ? optics.temperature : null);
/** Keep the virtual focal length and horizontal field in sync with a 36 mm frame. */
function change(value: number | null, millimeters = false) {
  if (fixed.value || value === null) return;
  const angle = roundAngle(millimeters ? MathUtils.radToDeg(2 * Math.atan(18 / value)) : value);
  if (live.value) optics.manual = angle;
  else {
    camera.fov = verticalFov(angle, camera.aspect);
    vertical.value = camera.fov;
    camera.updateProjectionMatrix();
  }
}
function resetLens() {
  if (live.value) {
    optics.manual = optics.deviceAngle ?? roundAngle(MathUtils.radToDeg(2 * Math.atan(Math.tan(Math.PI / 8) * camera.aspect)));
  } else {
    vertical.value = camera.fov = 45;
    camera.updateProjectionMatrix();
  }
}
/** Reset the virtual lens and composite settings without changing device calibration. */
function reset() {
  if (!live.value) resetLens();
  if (deviceEV.value === null) color.exposure = 0;
  if (deviceTemp.value === null) color.balance = 0;
}
</script>

<template>
  <div class="camera-parameters numeric-grid">
    <div class="lens-row">
      <GroupNumber id="focal-length" label="等效焦距" unit="mm" :value="focal" :disabled="fixed"
        :min="1.6" :max="2000" :step="1" :precision="1" @change="change($event, true)" />
      <ResetButton id="reset-focal-length" :label="optics.deviceAngle !== null ? '恢复设备等效焦距' : '恢复默认等效焦距'" :disabled="fixed" @click="resetLens" />
    </div>
    <div class="lens-row">
      <GroupNumber id="manual-fov" label="水平视场角" unit="°"
        :value="roundAngle(horizontal)" :disabled="fixed"
        :min="1" :max="170" :step="0.1" :drag-step="0.5" @change="change($event)" />
      <ResetButton id="reset-manual-fov" :label="optics.deviceAngle !== null ? '恢复设备水平视场角' : '恢复默认水平视场角'" :disabled="fixed" @click="resetLens" />
    </div>
    <div class="lens-row">
      <GroupNumber id="exposure" label="曝光补偿" unit="EV" :value="deviceEV ?? color.exposure" :disabled="locked || deviceEV !== null"
        :min="-4" :max="4" :step="0.1" @change="color.exposure = $event" />
      <ResetButton id="reset-exposure" label="重置曝光补偿" :disabled="locked || deviceEV !== null" @click="color.exposure = 0" />
    </div>
    <div class="lens-row">
      <GroupNumber id="balance" label="白平衡" :unit="deviceTemp === null ? '' : 'K'" :value="deviceTemp ?? color.balance"
        :disabled="locked || deviceTemp !== null" :min="-100" :max="100" :step="1" @change="color.balance = $event" />
      <ResetButton id="reset-balance" label="重置白平衡" :disabled="locked || deviceTemp !== null" @click="color.balance = 0" />
    </div>
    <NButton id="reset-object" secondary size="small" :disabled="locked || (deviceEV !== null && deviceTemp !== null)" @click="reset">
      {{ live ? "重置曝光和白平衡" : "重置虚拟相机" }}
    </NButton>
  </div>
</template>

<style scoped>
.lens-row { display:grid; grid-template-columns:minmax(0,1fr) 20px; align-items:center; }
.lens-row :deep(.placement-reset) { grid-area:1 / 2; }
#reset-object { grid-column: 1 / -1; }
</style>
