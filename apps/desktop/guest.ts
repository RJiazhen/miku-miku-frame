import { ref } from "vue";
/** Mirror the finished frame without creating a second WebGL context or camera stream. */
export function guestOutput(source: HTMLCanvasElement) {
  const active = ref(false);
  let child: Window | null = null;
  let stream: MediaStream | undefined;
  let timer: number | undefined;
  /** Stop copying frames even if the visitor window was closed independently. */
  function close() {
    window.clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
    child?.close();
    child = null;
    active.value = false;
  }
  /** Only a blank, same-origin guest view is permitted by the desktop main process. */
  function open() {
    child = window.open("about:blank", "mmf-guest");
    if (!child) return;
    const doc = child.document;
    doc.title = "MikuMikuFrame · 访客屏";
    doc.body.style.cssText = "margin:0;background:black;overflow:hidden;cursor:none";
    const image = doc.createElement("video");
    image.style.cssText = "display:block;width:100vw;height:100vh;object-fit:contain";
    image.muted = true;
    image.autoplay = true;
    doc.body.append(image);
    stream = source.captureStream(24);
    image.srcObject = stream;
    active.value = true;
    timer = window.setInterval(() => {
      if (child?.closed) close();
    }, 300);
  }

  /** Keep the visitor countdown outside the capture surface and copy only the shutter frame. */
  function present(seconds: number, review: boolean) {
    if (!child || child.closed) return;
    const doc = child.document;
    doc.querySelector("[data-overlay]")?.remove();
    if (!seconds && !review) return;
    const overlay = doc.createElement("div");
    overlay.dataset.overlay = "true";
    overlay.style.cssText =
      "position:fixed;inset:0;display:grid;place-items:center;color:white;font:bold 28vmin sans-serif;text-shadow:0 4px 28px #0009;background:#0003";
    if (review) {
      const still = doc.createElement("canvas");
      still.width = source.width;
      still.height = source.height;
      still.style.cssText = "width:100vw;height:100vh;object-fit:contain";
      still.getContext("2d")!.drawImage(source, 0, 0);
      overlay.style.background = "black";
      overlay.append(still);
    } else overlay.textContent = String(seconds);
    doc.body.append(overlay);
  }
  return {
    present,
    get preview() {
      return child?.document.querySelector("video");
    },
    close,
    open,
    active,
  };
}
