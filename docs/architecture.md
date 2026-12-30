# Desktop AR
Run vp install, then vp run start. A fresh checkout uses a procedural mannequin. For private PMX tests put the original ZIP at temp/model.zip. Never redistribute the model.

main.mjs opens a sandboxed Electron renderer. vp run build bundles apps/desktop into dist within that directory and converts the js-aruco2 module headers to ESM via vite.config.ts. No installer or hosted service is required. vp run test launches a hidden Electron smoke test with the mannequin and marker 7.

App.vue uses Vue 3 and Naive UI for the operator controls. camera.ts opens video-only system inputs, including UVC capture cards. studio.ts owns stream switching and feeds video directly to Three.js and downsamples separately for ArUco. POSIT uses an assumed 45 degree vertical FOV. The black square defines one world unit. Wall mode aligns up to marker top. Floor mode rotates up to the plane normal. PNG export reads the rendered canvas. Only load trusted self-contained GLBs. Snap Camera Kit integration is deferred pending an API token and published Lens configuration.

The camera menu enumerates video inputs at startup and on devicechange. Selection is passive until capture starts. A switch retains the current stream until the new video plays.

Development uses vp run dev. dev.mjs starts Vite on loopback and passes its port to Electron. CSS edits preserve the current stream. HTML and unaccepted TypeScript edits reload the renderer. Editing main.mjs restarts Electron. Production and tests continue loading built files.

The renderer guest.ts mirrors the WebGL canvas through a video-only captureStream capped at 25 fps. guest.mjs restricts child windows to a named blank guest and positions it on the first other display. The guest creates no camera, detector or WebGL renderer. Rendering stops on camera shutdown. Both desktop entry modules trigger a restart in development.

placement.ts controls scan, edit and locked modes. The black square width sets the centimeter scale. Editing moves the entire anchor in a fixed-depth camera plane. Only scan runs marker detection. Direct manual placement has no measured physical scale.

photos.mjs stores composited PNGs under userData/photos via temporary files and atomic rename. A random per-process mmf protocol host exposes only the file index, generated PNG names and on-demand previews. The history index is rebuilt from disk. Tests use isolated temp directories and reject downloads.

## Capture session
session.ts owns live, countdown and review. Advance the deadline only from a valid rendered frame. Loss of input or a required marker cancels the shot. Freeze the preserved WebGL buffer during review, copy it once to the guest overlay and encode that same buffer through photos.ts. A failed save can retry before leaving review. Retakes preserve prior files. Next resets the visitor's attempt count without releasing the camera or changing placement.

## Models and performance

models.ts loads the local PMX ZIP in memory with the fflate module shipped by Three.js. It resolves GBK or UTF-8 texture paths inside the archive, limits large PNGs to 1536 pixels per side, and releases old model resources. Imports share the content-addressed photos/models store with shot records. Local storage tracks names and selection order. Existing userData/model.bin remains readable as a legacy history entry. Public assets are opt-in via Vite imports. Test archives, user photos and old unpacked model directories must never enter the packages.

presets.ts holds named arm rotations and face weights. character.ts bridges the picnic PMX skeleton, including its auxiliary sleeve chains. The preview animates breathing, swaying and blinks. The countdown renders the selected base pose without transient motion. Other rigs can use separate adapters. There is no joint editor.

## External shutter

The optional MMF_SHUTTER executable receives a fixed capture argument in shutter.mjs. The renderer cannot specify an executable or arguments. The main process keeps the original JPEG, then studio.ts composites at the image resolution when framing matches. Normal capture never requires a helper. Test mode uses a synthetic JPEG and temporary photo store.

## Opening local projects

History resolves the saved file. The application compatibility layer in adapters/open queries the current OS association for each file. Register application-specific importers in index.mjs. Blender receives the project path as a separate argument and imports into a fresh process. Other applications and unavailable association lookups use the default shell action.
