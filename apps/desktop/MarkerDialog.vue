<script setup lang="ts">
import { ref } from "vue";
import { NButton } from "naive-ui";
import markerURL from "./public/marker.svg?url&no-inline";

const dialog = ref<HTMLDialogElement>();
const image = ref<HTMLImageElement>();
const menu = ref<{ x: number; y: number }>();
const status = ref("");
const ready = ref(false);
function show() {
  menu.value = undefined;
  status.value = "";
  dialog.value?.showModal();
}
function context(event: MouseEvent) {
  const rect = dialog.value!.getBoundingClientRect();
  menu.value = {
    x: Math.max(8, Math.min(rect.width - 132, event.clientX - rect.left)),
    y: Math.max(8, Math.min(rect.height - 46, event.clientY - rect.top)),
  };
}
function dismiss(event: Event) {
  if (menu.value) {
    event.preventDefault();
    menu.value = undefined;
  }
}
async function copy() {
  menu.value = undefined;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2000;
    canvas.getContext("2d")!.drawImage(image.value!, 0, 0, canvas.width, canvas.height);
    const png = new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("PNG")), "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    status.value = "定位图已复制";
  } catch {
    status.value = "复制失败，请检查剪贴板权限";
  }
}
/** Print only the vector image, retaining the white border required by the detector. */
async function print() {
  const frame = document.createElement("iframe");
  frame.title = "打印定位图";
  frame.style.cssText = "position:fixed;left:-3000px;width:800px;height:900px;border:0";
  document.body.append(frame);
  try {
    const doc = frame.contentDocument!;
    const sheet = doc.createElement("img");
    sheet.src = image.value!.src;
    sheet.style.cssText = "display:block;width:180mm;max-width:100%;height:auto;margin:0 auto";
    doc.body.style.margin = "0";
    doc.body.append(sheet);
    await sheet.decode();
    const page = frame.contentWindow!;
    page.addEventListener("afterprint", () => frame.remove(), { once: true });
    page.print();
    setTimeout(() => frame.remove(), 120000);
  } catch {
    frame.remove();
    status.value = "无法打开打印窗口，请重试";
  }
}
</script>

<template>
  <NButton id="show-marker" secondary @click="show">
    <template #icon>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="9" cy="9" r="2" />
        <path d="m3 18 5-5 3 3 5-6 5 6" />
      </svg>
    </template>
    查看定位图
  </NButton>
  <Teleport to="body">
    <dialog ref="dialog" id="marker-dialog" aria-labelledby="marker-title"
      @pointerdown="menu = undefined" @cancel="dismiss">
      <div class="heading">
        <strong id="marker-title">定位图</strong>
        <NButton id="close-marker" quaternary aria-label="关闭定位图" @click="dialog?.close()">✕</NButton>
      </div>
      <img ref="image" :src="markerURL" alt="黑白定位图，四周留白" draggable="false"
        @load="ready = true" @contextmenu.prevent="context" />
      <div class="actions">
        <small role="status">{{ status || "打印时请保留四周白边" }}</small>
        <NButton :disabled="!ready" @click="copy">复制图片</NButton>
        <NButton id="print-marker" type="primary" :disabled="!ready" @click="print">打印</NButton>
      </div>
      <button v-if="menu" class="copy-menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
        @pointerdown.stop @click="copy">复制图片</button>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog { padding:18px; background:#172530; color:#edfaff; border:1px solid var(--line); border-radius:12px; font:14px system-ui; }
dialog::backdrop { background:#040b13ab; }
img { display:block; width:min(64vw, calc(100vh - 170px), 640px); aspect-ratio:1; object-fit:contain; }
.heading, .actions { display:flex; gap:8px; align-items:center; }
.heading { margin-bottom:12px; }
.actions { margin-top:16px; }
strong, small { margin-right:auto; }
small { color:var(--muted); }
.copy-menu { position:absolute; width:120px; padding:9px; border-radius:6px; background:#1b2b36; color:#edfaff; border:1px solid var(--line); cursor:pointer; }
.copy-menu:hover { background:#28424a; color:var(--mint); }
</style>
