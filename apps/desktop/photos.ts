import type { Capture } from "./snapshot";
import { ref } from "vue";
const endpoint = "mmf://" + new URLSearchParams(location.search).get("photos") + "/";

/** Return the private session URL for a saved photo. */
export function photoURL(name: string) {
  return endpoint + name;
}

/** Load only the file index until the operator opens history. */
export function usePhotos() {
  const photos = ref<string[]>([]);
  const saving = ref(false),
    unavailable = ref(false);
  /** Refresh history after startup and when reopening the drawer. */
  async function refresh() {
    try {
      const result = await fetch(endpoint, { cache: "no-store" });
      if (!result.ok) throw Error("History unavailable");
      photos.value = await result.json();
      unavailable.value = false;
    } catch {
      unavailable.value = true;
    }
  }
  /** Encode the current composite and wait for atomic publication on disk. */
  async function save(canvas: HTMLCanvasElement, record: Capture) {
    saving.value = true;
    try {
      /** Encode a frozen image without sampling the live camera again. */
      function png(input: HTMLCanvasElement) {
        return new Promise<Blob>((resolve, reject) =>
          input.toBlob(
            (data) => (data ? resolve(data) : reject(Error("PNG encoding failed"))),
            "image/png",
          ),
        );
      }
      const form = new FormData();
      const [photo, raw, asset] = await Promise.all([
        png(canvas),
        record.original ? png(record.original) : null,
        record.archive(record.scene.model.format),
      ]);
      record.scene.model.asset = asset;
      form.set("scene", JSON.stringify(record.scene));
      form.set("photo", photo, "photo.png");
      if (raw) form.set("original", raw, "original.png");
      const result = await fetch(endpoint, { method: "POST", body: form });
      if (!result.ok) throw Error("Save failed");
      const name = await result.json();
      photos.value = [name, ...photos.value.filter((p) => p !== name)];
    } finally {
      saving.value = false;
    }
  }
  void refresh();
  return { photos, saving, unavailable, refresh, save };
}
