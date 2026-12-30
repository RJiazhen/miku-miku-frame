import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { extname, win32 } from "node:path";

// Use a new Blender process. The file path is an argument, never Python source.
const script = `import bpy, sys, traceback, math
from mathutils import Vector
path = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_homefile(use_empty=True)
prefs = bpy.context.preferences
splash, dirty = prefs.view.show_splash, prefs.is_dirty
prefs.view.show_splash = False
prefs.is_dirty = dirty

# Rebuilding the startup file invalidates the current UI context. Import on the
# next event loop with a real window, 3D area and region for the glTF operators.
def fit_photo(scene, camera, plate, view, region):
    # Old exports put the image at 80% of the far clip. Adjust only that layout,
    # scaling around the optical center to preserve every projected image pixel.
    depth = -plate.location.z
    if math.isclose(depth, camera.data.clip_end * 0.8, rel_tol=1e-5):
        graph = bpy.context.evaluated_depsgraph_get()
        world_to_camera = camera.matrix_world.inverted()
        back = 0
        for obj in scene.objects:
            if obj == plate or obj.type != "MESH" or not obj.visible_get():
                continue
            mesh = obj.evaluated_get(graph)
            transform = world_to_camera @ mesh.matrix_world
            back = max(back, max(-(transform @ Vector(corner)).z for corner in mesh.bound_box))
        if 0 < back * 1.05 < depth:
            factor = back * 1.05 / depth
            plate.location *= factor
            plate.scale *= factor
    # Enlarge the on-screen camera border without changing the camera lens.
    aspect = scene.render.resolution_x / scene.render.resolution_y
    fit = min(1, aspect * region.height / max(1, region.width))
    view.region_3d.view_camera_zoom = 50 * (math.sqrt(4 * 0.9 * fit) - math.sqrt(2))
    view.region_3d.view_camera_offset = (0, 0)

def load_capture():
    try:
        prefs.view.show_splash = splash
        prefs.is_dirty = dirty
        window = bpy.context.window_manager.windows[0]
        area = next(a for a in window.screen.areas if a.type == "VIEW_3D")
        region = next(r for r in area.regions if r.type == "WINDOW")
        with bpy.context.temp_override(window=window, area=area, region=region):
            if "FINISHED" not in bpy.ops.import_scene.gltf(filepath=path):
                raise RuntimeError("Scene import failed")
            scene = bpy.context.scene
            camera = next((o for o in scene.objects if o.type == "CAMERA" and o.name.startswith("Capture Camera")), None)
            view = area.spaces.active
            view.shading.type = "MATERIAL"
            if camera:
                scene.camera = camera
                view.camera = camera
                view.region_3d.view_perspective = "CAMERA"
                view.overlay.show_overlays = False
                plate = next((o for o in camera.children if o.name.startswith("Original Photo") and o.type == "MESH"), None)
                if plate and plate.active_material and plate.active_material.node_tree:
                    image = next((n.image for n in plate.active_material.node_tree.nodes if n.type == "TEX_IMAGE" and n.image), None)
                    if image and min(image.size) > 0:
                        scene.render.resolution_x, scene.render.resolution_y = image.size
                        scene.render.resolution_percentage = 100
                        scene.render.pixel_aspect_x = scene.render.pixel_aspect_y = 1
                        fit_photo(scene, camera, plate, view, region)
            area.tag_redraw()
        print("MMF_IMPORT_READY", flush=True)
    except Exception:
        traceback.print_exc()
        print("MMF_IMPORT_FAILED", flush=True)

if bpy.app.background:
    load_capture()
else:
    bpy.app.timers.register(load_capture, first_interval=0.1)
`;

/** Only handle a known Blender executable and the two glTF variants. */
export function supports(file, app) {
  if (![".glb", ".gltf"].includes(extname(file).toLowerCase()) || !app?.executable) return false;
  return (
    app.id === "org.blenderfoundation.blender" ||
    (!app.id &&
      win32.isAbsolute(app.executable) &&
      win32.basename(app.executable).toLowerCase() === "blender.exe")
  );
}

/** Pass a fixed script before the argument delimiter to bypass native .blend loading. */
export function blenderArgs(file) {
  return ["--disable-autoexec", "--python-expr", script, "--", file];
}

/** Launch independently so the editor survives the photo booth closing. */
export async function open(file, app) {
  const child = spawn(app.executable, blenderArgs(file), {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: false,
  });
  const lines = createInterface({ input: child.stdout });
  await new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => finish(false), 120000);
    /** Stop monitoring once Blender confirms the actual import, not just process launch. */
    function finish(ok) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      lines.removeAllListeners("line");
      lines.close();
      child.stdout.resume();
      child.stdout.unref();
      child.unref();
      if (ok) resolve();
      else reject(Object.assign(Error("Blender import failed"), { code: "BLENDER_IMPORT" }));
    }
    child.once("error", () => finish(false));
    child.once("exit", () => finish(false));
    lines.on("line", (line) => {
      if (line === "MMF_IMPORT_READY" || line === "MMF_IMPORT_FAILED")
        finish(line === "MMF_IMPORT_READY");
    });
  });
}
