<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { roundAngle } from "./angles";
import { scrub } from "./scrub";

const props = defineProps<{
  empty?: boolean; unit?: string; precision?: number; dragStep?: number;
  label: string; value: number; min: number; max: number; step: number; disabled: boolean;
}>();
const emit = defineEmits<{ change: [number]; clear: [] }>();
const editing = ref(false);
const input = ref<HTMLInputElement>();
const draft = ref("");
const digits = props.precision ?? (props.step === 1 ? 0 : props.step === 0.1 ? 1 : 2);
let dragged = false;
watch(() => props.disabled, () => { editing.value = false; });

function update(n: number) {
  if (props.disabled || !Number.isFinite(n)) return;
  const bounded = Math.max(props.min, Math.min(props.max, n));
  const value = props.unit === "°" ? roundAngle(bounded) : Number(bounded.toFixed(digits));
  draft.value = value.toFixed(digits);
  emit("change", value);
}

function drag(event: PointerEvent) {
  dragged = false;
  scrub(event, props.empty ? null : props.value, props.min, props.max, props.dragStep ?? props.step, (n) => {
    dragged = true;
    update(n);
  });
}

async function edit(event: MouseEvent) {
  if (dragged && event.detail) return;
  draft.value = props.empty ? "" : props.value.toFixed(digits);
  editing.value = true;
  await nextTick();
  input.value?.focus();
  input.value?.setSelectionRange(draft.value.length, draft.value.length);
}

function leave(event: FocusEvent) {
  if (event.currentTarget instanceof HTMLElement && event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)) return;
  commit();
}

function commit() {
  if (!editing.value) return;
  editing.value = false;
  if (draft.value.trim()) update(Number(draft.value));
  else emit("clear");
}

function adjust(direction: number) {
  const n = editing.value && draft.value.trim() ? Number(draft.value) : props.value;
  update((Number.isFinite(n) ? n : props.value) + direction * props.step);
}

</script>

<template>
  <div class="group-number">
    <span>{{ label }}</span>
    <div class="number-control" @keydown.esc="editing = false"
      @focusout="leave">
      <template v-if="editing">
        <button :aria-label="'减少' + label" @mousedown.prevent @click="adjust(-1)">−</button>
        <input ref="input" v-model="draft" :aria-label="label" inputmode="decimal"
          @keydown.enter.prevent="commit" @keydown.up.prevent="adjust(1)" @keydown.down.prevent="adjust(-1)" />
        <button :aria-label="'增加' + label" @mousedown.prevent @click="adjust(1)">+</button>
      </template>
      <button v-else class="drag-value" :disabled="disabled" :aria-label="label"
        title="左右拖动调节，点击输入" @pointerdown="drag" @click="edit">
        {{ empty ? "—" : value.toFixed(digits) }}
      </button>
      <template v-if="!editing && !disabled">
        <button v-for="direction in [-1, 1]" :key="direction" class="step-arrow"
          :aria-label="(direction < 0 ? '减少' : '增加') + label" @click="adjust(direction)">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path :d="direction < 0 ? 'M8 2 4 6 8 10' : 'M4 2 8 6 4 10'" fill="none" stroke="currentColor" stroke-width="1.5"/>
          </svg>
        </button>
      </template>
    </div>
    <span class="unit">{{ unit }}</span>
  </div>
</template>

<style scoped>
.group-number { display:grid; grid-template-columns:calc(var(--field-label) + var(--field-gap) - 3px) minmax(0, 100px) var(--unit-width, 20px); align-items:center; gap:3px; font-size:13px; }
.group-number > span:first-child { text-align:right; margin-right:calc(var(--field-gap) - 3px); }
.number-control { position:relative; }
.step-arrow { position:absolute; left:0; display:grid; place-items:center; opacity:0; color:var(--muted); }
.step-arrow:last-child { left:auto; right:0; }
.number-control:is(:hover,:focus-within) .step-arrow { opacity:1; }
.unit { color:var(--muted); font-size:12px; }
.number-control { display:flex; align-items:center; background:#1b2b36; border-radius:5px; overflow:hidden; }
button, input { height:28px; padding:0; border:none; background:transparent; color:inherit; font:inherit; font-variant-numeric:tabular-nums; text-align:center; }
button { width:18px; cursor:pointer; }
button:hover:enabled { color:var(--mint); background:#28424a; }
button:disabled { opacity:.5; cursor:not-allowed; }
.number-control input, .number-control .drag-value {
  box-sizing: border-box;
  font: 13px ui-monospace, Menlo, Consolas, monospace;
  text-align: center;
}
.drag-value { width:100%; }
.drag-value:enabled { cursor:ew-resize; }
.number-control input { caret-color:var(--mint); cursor:text; }
input { min-width:0; flex:1; background:#09141c; outline:none; }
</style>
