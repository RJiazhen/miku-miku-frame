import { defaultApp } from "./default-app.mjs";
import * as blender from "./blender.mjs";

const adapters = [blender];

/** Route special import workflows by default application, preserving normal OS behavior otherwise. */
export async function openFile(file, { resolve = defaultApp, systemOpen } = {}) {
  let app;
  try {
    app = await resolve(file);
  } catch {
    // Lookup can be unavailable in managed environments. The OS still owns the association.
  }
  const adapter = adapters.find((candidate) => candidate.supports(file, app));
  if (adapter) {
    await adapter.open(file, app);
    return;
  }
  const open = systemOpen ?? (await import("electron")).shell.openPath;
  const error = await open(file);
  if (error) throw Error(error);
}
