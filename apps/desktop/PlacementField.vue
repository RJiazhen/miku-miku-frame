<script setup lang="ts" vapor>
import GroupNumber from "./GroupNumber.vue";

const props = defineProps<{
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  unit?: "%" | "°";
}>();
const emit = defineEmits<{ change: [value: number] }>();
</script>

<template>
  <GroupNumber
    class="placement-field"
    v-bind="props"
    :step="0.1"
    :drag-step="unit === '°' ? 0.1 : 1"
    @change="emit('change', $event)"
  />
</template>
