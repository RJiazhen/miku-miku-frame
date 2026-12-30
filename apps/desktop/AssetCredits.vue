<script setup lang="ts" vapor>
import { onMounted, ref } from "vue";
import { modelTerms, poseSource } from "./assetLinks.mjs";
import { photoURL } from "./photos";
import { appVersion } from "./version";
import noticeURL from "./standing/readme.txt?url";

const notice = ref("正在读取原始说明…");
const logFile = ref("");

/** Decode the bundled Japanese source without changing the author's original file. */
async function loadNotice() {
  try {
    const response = await fetch(noticeURL);
    if (!response.ok) throw Error("Missing pose notice");
    notice.value = new TextDecoder("shift-jis").decode(await response.arrayBuffer());
  } catch {
    notice.value = "原始说明读取失败，请查看上方的作者发布页。";
  }
}
/** Read the production log location exposed by the local application protocol. */
async function loadLogPath() {
  try {
    const response = await fetch(photoURL("diagnostics"), { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data?.logFile === "string") logFile.value = data.logFile;
  } catch {
    // The log path is informational only.
  }
}
onMounted(() => {
  void loadNotice();
  void loadLogPath();
});
</script>

<template>
  <article class="credits">
    <header class="about-heading">
      <h2>素材与授权</h2>
      <span class="version">版本 {{ appVersion }}</span>
    </header>
    <section>
      <h3>内置模型</h3>
      <p>ダークネス渋（AvatarSample_1 Darkness）</p>
      <p>作者　VRoid Project</p>
      <a :href="modelTerms" target="_blank" rel="noopener noreferrer">查看模型使用条款 ↗</a>
    </section>
    <section>
      <h3>站姿 01–20</h3>
      <p>モブ用普通のポーズ集 · 无表情版</p>
      <p>作者　ゴロゴロウ</p>
      <a :href="poseSource" target="_blank" rel="noopener noreferrer">查看作者发布页 ↗</a>
      <details>
        <summary>原始说明（日文）</summary>
        <pre lang="ja">{{ notice }}</pre>
      </details>
    </section>
    <section>
      <h3>运行日志</h3>
      <p class="log-path">{{ logFile || "正在读取日志位置…" }}</p>
    </section>
  </article>
</template>

<style scoped>
.credits {
  color: #edfaff;
  line-height: 1.65;
}
.about-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.credits h2 {
  font-size: 20px;
  margin: 0;
}
.version {
  color: var(--mint);
  font-size: 13px;
  white-space: nowrap;
}
.log-path {
  overflow-wrap: anywhere;
}
.credits section {
  gap: 6px;
  padding: 16px 0;
  border-top: 1px solid var(--line);
}
.credits h3,
.credits p {
  margin: 0;
}
.credits h3 {
  font-size: 15px;
}
.credits p,
.credits pre {
  color: var(--muted);
}
.credits a {
  color: var(--mint);
  text-underline-offset: 4px;
}
.credits summary {
  justify-content: space-between;
}
.credits pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  font-size: 13px;
  margin: 0;
}
</style>
