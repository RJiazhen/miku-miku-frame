<script setup lang="ts" vapor>
import { NButton } from "naive-ui";

defineProps<{ label: string }>();
</script>

<template>
  <NButton
    class="placement-reset"
    quaternary
    size="small"
    :title="label"
    :aria-label="label"
  >
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 4v6h6M3.5 10a8.5 8.5 0 1 1 1.7 7.5" />
    </svg>
  </NButton>
</template>
