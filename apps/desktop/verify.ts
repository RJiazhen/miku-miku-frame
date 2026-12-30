import { poseNames } from "./presets";
import { avatars } from "./models";
import { preferredInput } from "./camera";
import { formatAngle } from "./angles";
import { dragDelta } from "./scrub";
import { photoURL } from "./photos";
import standingURL from "./standing/立03表情無し.vmd?url";
import markerURL from "./public/marker.svg?url&no-inline";
import type { Ref } from "vue";
/** Wait for a browser event to change visible application state. */
async function until(check: () => boolean) {
  for (let i = 0; i < 80; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error(document.querySelector("output")!.value + " " + check.toString());
}
/** Exercise Chromium's simulated cameras, then send marker frames through the video pipeline. */
export async function verify(
  currentVideo: () => HTMLVideoElement,
  guest: ReturnType<typeof import("./guest").guestOutput>,
  devices: Ref<{ label: string; value: string }[]>,
  device: Ref<string | null>,
  placement: ReturnType<typeof import("./placement").usePlacement>,
  character: ReturnType<typeof import("./character").useCharacter>,
  restoreSelection: () => Promise<void>,
  light: ReturnType<typeof import("./lighting").useLighting>["settings"],
  optics: ReturnType<typeof import("./optics").useOptics>["optics"],
  camera: import("three").PerspectiveCamera,
  sony: Ref<boolean>,
  plate: import("three").Mesh<import("three").PlaneGeometry, import("three").MeshBasicMaterial>,
  view: import("three").PerspectiveCamera,
  trackpad: Ref<boolean>,
) {
  if (!character.available.value) throw Error("Unexpected model");
  const { wall: wallMode, mode, size, turn } = placement;
  const avatar = avatars.get(turn.children[0].children[0]);
  /** Measure raw ankle and toe heights without operator transforms. */
  function footHeights() {
    return (["leftFoot", "rightFoot", "leftToes", "rightToes"] as const).map((name) => {
      const bone = avatar!.humanoid.getRawBoneNode(name)!;
      return avatar!.scene.worldToLocal(bone.getWorldPosition(bone.position.clone())).y;
    });
  }
  const restingFeet = avatar && footHeights();
  /** Check that the skinned arm segments end at the actual elbow and wrist. */
  function verifyArms() {
    if (!turn.getObjectByName("左/腕D")) return;
    for (const side of ["左", "右"]) {
      for (const [joint, end] of [
        ["腕", "ひじ"],
        ["ひじ", "手首"],
      ]) {
        const tip = turn.getObjectByName(side + "/" + joint + "D先")!;
        const control = turn.getObjectByName(side + end)!;
        const delta = tip
          .getWorldPosition(tip.position.clone())
          .distanceTo(control.getWorldPosition(control.position.clone()));
        if (delta > 0.001) throw Error(side + joint + " disconnected: " + delta);
      }
    }
    console.log("PMX arm alignment OK", character.pose.value);
  }

  if (turn.getObjectByName("j_hair_twin_l_000_wj")) {
    const { verifyHair } = await import("./verifyHair");
    verifyHair(turn.children[0].children[0] as import("three").SkinnedMesh, character);
  }
  const lid = turn.getObjectByName("tl_eyelid_l_a_w");
  const lip = turn.getObjectByName("tl_kuti_d_wj");
  if (lid && lip) {
    const saved = character.expression.value;
    character.expression.value = "自然";
    character.update(0, false);
    const neutral = [lid.position.clone(), lip.position.clone()];
    const results = new Set<string>();
    for (const face of ["微笑", "开怀笑", "眨单眼", "惊讶", "自然"]) {
      character.expression.value = face;
      character.update(0, false);
      results.add(JSON.stringify([lid.position, lip.position]));
    }
    if (results.size !== 5 || !lid.position.equals(neutral[0]) || !lip.position.equals(neutral[1]))
      throw Error("PMX facial bone reset");
    character.expression.value = saved;
    console.log("PMX five expressions and neutral reset OK");
  }
  const canvas = document.querySelector<HTMLCanvasElement>("main canvas")!;
  /** Activate an operator action after Vue has updated the toolbar. */
  function click(id: string) {
    document.querySelector<HTMLButtonElement>("#" + id)!.click();
  }
  /** Replay deterministic touch points on the operator surface. */
  function touch(type: string, pointerId: number, x: number, y: number) {
    canvas.dispatchEvent(
      new PointerEvent("pointer" + type, {
        pointerType: "touch",
        pointerId,
        clientX: x,
        clientY: y,
      }),
    );
  }
  /** Select by label because an earlier device menu may still be animating out. */
  async function selectPreview(width: number) {
    document.querySelector<HTMLElement>("#preview-quality .n-base-selection")!.click();
    /** Match only preview options, never a camera device. */
    const option = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".n-base-select-option")).find((item) =>
        item.textContent?.includes(width + " 宽"),
      );
    await until(() => !!option());
    option()!.click();
    await until(() => canvas.width === width && (!guest.active.value || guest.preview?.videoWidth === width));
  }
  const shot = document.querySelector<HTMLButtonElement>("#shot")!;
  const open = document.querySelector<HTMLButtonElement>("#openCam")!;
  await until(() => devices.value.length >= 3);
  if (
    preferredInput([
      { deviceId: "builtin", label: "FaceTime HD Camera" },
      { deviceId: "desk", label: "iPhone Desk View" },
      { deviceId: "phone", label: "iPhone (2) Camera" },
    ]) !== "phone"
  )
    throw Error("iPhone camera preference");
  if (
    formatAngle(57.8224) !== "57.8°" ||
    formatAngle(-2.25) !== "-2.3°" ||
    formatAngle(32) !== "32.0°"
  )
    throw Error("Angle precision");
  const stage = document.querySelector("main")!;
  if (
    !stage.clientWidth ||
    !open ||
    !document.querySelector("#current-model") ||
    !document.querySelector("#devices") ||
    document.querySelector("aside")?.inert ||
    open.disabled ||
    !placement.manual.value || mode.value !== "edit" || shot.disabled ||
    getComputedStyle(canvas).visibility === "hidden" ||
    open.textContent?.trim() !== "连接相机" || !open.querySelector("svg")
  )
    throw Error("Idle preview");
  if (!document.querySelector("#tracking:disabled"))
    throw Error("Offline placement controls");
  click("show-marker");
  await until(() => !!document.querySelector("#marker-dialog[open] #print-marker:enabled"));
  const markerImage = document.querySelector<HTMLImageElement>("#marker-dialog img")!;
  const markerBox = markerImage.getBoundingClientRect();
  if (!markerBox.width || markerBox.width !== markerBox.height || markerBox.bottom > innerHeight) throw Error("Marker preview cropped");
  markerImage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await until(() => !!document.querySelector(".copy-menu"));
  // Inspect clipboard output without overwriting the operator's clipboard.
  let copied: Blob | undefined;
  const clipboard = navigator.clipboard;
  const write = clipboard.write;
  try {
    clipboard.write = async items => { copied = await items[0].getType("image/png"); };
    document.querySelector<HTMLButtonElement>(".copy-menu")!.click();
    await until(() => !!copied);
    const bitmap = await createImageBitmap(copied!);
    const sample = document.createElement("canvas").getContext("2d")!;
    sample.canvas.width = sample.canvas.height = 10;
    sample.imageSmoothingEnabled = false;
    sample.drawImage(bitmap, 0, 0, 10, 10);
    const pixels = sample.getImageData(0,0,10,10).data;
    if (bitmap.width !== 2000 || bitmap.height !== 2000 || pixels[0] !== 255 ||
        pixels[44] !== 0 || pixels[47] !== 255 || pixels[396] !== 255)
      throw Error("Marker border lost " + [bitmap.width, bitmap.height, pixels[0], pixels[44], pixels[47], pixels[396]]);
    bitmap.close();
  } finally {
    clipboard.write = write;
  }
  // Intercept printing only inside the temporary frame, before image decode completes.
  let printImage = "";
  click("print-marker");
  const printPage = document.querySelector<HTMLIFrameElement>('iframe[title="打印定位图"]')!.contentWindow!;
  printPage.print = () => {
    printImage = printPage.document.querySelector("img")!.src;
    printPage.dispatchEvent(new Event("afterprint"));
  };
  await until(() => printImage === markerImage.src);
  click("close-marker");
  console.log("Complete marker, PNG clipboard payload and print frame OK");
  click("about");
  await until(() => !!document.querySelector(".credits pre")?.textContent?.includes("ゴロゴロウ"));
  if (document.querySelectorAll(".credits a[href^='https://']").length !== 2)
    throw Error("Missing asset references");
  if (!/^版本 \d+\.\d+\.\d+$/.test(document.querySelector(".credits .version")?.textContent?.trim() ?? ""))
    throw Error("Missing about version");
  await until(() => !!document.querySelector(".credits .log-path")?.textContent?.includes("main.log"));
  document.querySelector<HTMLElement>(".n-drawer-header__close")!.click();
  await until(() => !document.querySelector(".credits"));
  console.log("Offline asset credits OK");
  const overlay = canvas.nextElementSibling as HTMLCanvasElement;
  await until(() => !!overlay && !overlay.hidden);
  const idleBeforeGrid = character.idle.value;
  character.idle.value = false;
  await new Promise((resolve) => setTimeout(resolve, 150));
  async function editNumber(id: string) {
    const control = document.querySelector<HTMLElement>("#" + id)!;
    if (control.querySelector("input")) throw Error("Numeric input open by default");
    const unit = control.querySelector(".unit")!.textContent;
    control.querySelector("button")!.click();
    await until(() => !!control.querySelector("input"));
    if (control.querySelectorAll("button").length !== 2 || control.querySelector(".unit")!.textContent !== unit)
      throw Error("Numeric step controls or unit missing");
  }
  const exposureButton = document.querySelector<HTMLButtonElement>("#exposure button")!;
  exposureButton.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -1 }));
  if (exposureButton.textContent?.trim() !== "0.0") throw Error("Wheel changed exposure");
  document.querySelectorAll<HTMLButtonElement>("#exposure .step-arrow")[1].click();
  await until(() => exposureButton.textContent?.trim() === "0.1");
  click("reset-exposure");
  await until(() => exposureButton.textContent?.trim() === "0.0");
  const arrows = document.querySelectorAll<HTMLButtonElement>("#exposure .step-arrow");
  arrows[1].click();
  await until(() => exposureButton.textContent?.trim() === "0.1");
  arrows[0].click();
  await until(() => exposureButton.textContent?.trim() === "0.0");
  const neutralFrame = canvas.toDataURL();
  for (const [id, expected] of [["exposure", -0.2], ["balance", -2]] as const) {
    const field = document.querySelector<HTMLButtonElement>("#" + id + " button")!;
    field.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 100 }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 92 }));
    window.dispatchEvent(new PointerEvent("pointerup"));
    await until(() => Number(field.textContent) === expected);
  }
  click("reset-object");
  await until(() => canvas.toDataURL() === neutralFrame);
  console.log("Camera exposure and balance drag OK");
  await editNumber("exposure");
  setEditorField("曝光补偿", "-1", ".camera-parameters");
  await until(() => canvas.toDataURL() !== neutralFrame);
  const exposedFrame = canvas.toDataURL();
  await editNumber("balance");
  setEditorField("白平衡", "40", ".camera-parameters");
  await until(() => canvas.toDataURL() !== exposedFrame);
  click("reset-object");
  await until(() => canvas.toDataURL() === neutralFrame);
  console.log("Exposure, white balance and neutral reset OK");
  const withGrid = overlay.toDataURL();
  // Only the stencil pass sees this mesh on the operator canvas.
  const gridModel = turn.children[0];
  gridModel.visible = false;
  placement.renderControls(true);
  const unmasked = overlay.toDataURL();
  gridModel.visible = true;
  placement.renderControls(true);
  if (unmasked === withGrid || overlay.toDataURL() !== withGrid)
    throw Error("Ground grid ignored the model silhouette");
  console.log("Model occludes ground grid OK");
  click("ground-grid");
  await until(() => !placement.showGround.value && overlay.toDataURL() !== withGrid);
  click("ground-grid");
  await until(() => placement.showGround.value && overlay.toDataURL() === withGrid);
  character.idle.value = idleBeforeGrid;
  console.log("Independent ground overlay OK");
  const sceneGroup = document.querySelector("#lighting")!.closest("details")!;
  click("auto-light");
  await until(() => !light.auto);
  if (sceneGroup.open) throw Error("Light toggle changed disclosure");
  const keyLight = turn.parent!.parent!.getObjectByName("手动主光") as import("three").DirectionalLight;
  const scene = turn.parent!.parent!;
  for (const name of ["主光", "轮廓光", "环境光"]) {
    const auto = scene.getObjectByName(name) as import("three").Light;
    const manual = scene.getObjectByName("手动" + name) as import("three").Light;
    if (auto.visible || !manual.visible || auto.type !== manual.type ||
        !auto.position.equals(manual.position) || !auto.color.equals(manual.color) ||
        auto.intensity !== manual.intensity) throw Error("Manual rig mismatch " + name);
  }
  console.log("Independent manual trio matches initial automatic lighting");
  light.brightness = 50;
  await until(() => Math.abs(keyLight.intensity - 0.64) < 0.001);
  click("auto-light");
  await until(() => light.auto && !keyLight.visible);
  click("auto-light");
  await until(() => keyLight.visible && light.brightness === 50);
  light.brightness = 100;
  click("auto-light");
  console.log("Offline lighting switch and intensity OK");
  const ground = placement.initialGround();
  const sole = turn.localToWorld(turn.position.clone().set(0, -0.5, 0));
  if (Math.abs(ground.elements[13] - sole.y) > 1e-6) throw Error("Grid above or below soles");
  click("scene-editor");
  await until(() => !!document.querySelector("#observer") && !overlay.isConnected);
  if (character.hair.settings.available) {
    click("hair-debug");
    await until(() => !!character.hair.guide()?.children.length);
    await new Promise(resolve => setTimeout(resolve, 150));
    if (character.hair.guide()?.parent) throw Error("Collision guide leaked into scene");
    click("hair-debug");
    await until(() => !character.hair.guide());
    console.log("Editor-only hair colliders OK");
  }
  click("world-grid");
  await until(() => document.querySelector("#world-grid")?.getAttribute("aria-checked") === "false");
  if (!placement.showGround.value) throw Error("World grid changed the capture guide");
  if (plate.visible) throw Error("Camera plate without a video feed");
  const autoRows = document.querySelectorAll<HTMLButtonElement>(".auto-lamp");
  if (autoRows.length !== 3) throw Error("Missing automatic light rows");
  for (const row of autoRows) {
    const marker = plate.parent?.getObjectByName(row.textContent!.trim());
    if (!marker?.visible) throw Error("Missing automatic light marker");
    row.click();
    await until(() => !!document.querySelector("#lamp-power .drag-value:disabled"));
    if (document.querySelector("#remove-lamp")) throw Error("Editable automatic lamp");
  }
  console.log("Three read-only automatic lights in viewport OK");
  const observerCanvas = document.querySelector<HTMLCanvasElement>("#observer")!;
  const hoverBounds = observerCanvas.getBoundingClientRect();
  /** Exercise the actual mouse hit test at a normalized viewport point. */
  function hoverAt(x: number, y: number) {
    observerCanvas.dispatchEvent(new PointerEvent("pointermove", {
      pointerType: "mouse", clientX: hoverBounds.left + x * hoverBounds.width, clientY: hoverBounds.top + y * hoverBounds.height,
    }));
  }
  window.dispatchEvent(new KeyboardEvent("keydown", { key: ".", code: "NumpadDecimal" }));
  hoverAt(0.5, 0.5);
  await until(() => observerCanvas.style.cursor === "pointer");
  hoverAt(0.01, 0.01);
  await until(() => observerCanvas.style.cursor === "default");
  console.log("Editor selectable and empty space cursors OK");
  const cameraStart = camera.matrixWorld.clone();
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "Numpad3" }));
  await new Promise((resolve) => setTimeout(resolve, 120));
  if (!camera.matrixWorld.equals(cameraStart)) throw Error("Observation moved the capture camera");
  click("select-model");
  await until(() => !!document.querySelector("#reset")?.getClientRects().length);
  const resetBox = document.querySelector("#reset")!.getBoundingClientRect();
  const actionBox = document.querySelector(".adjustment-actions")!.getBoundingClientRect();
  if (Math.abs(resetBox.left + resetBox.right - actionBox.left - actionBox.right) > 1)
    throw Error("Reset button is off center");
  console.log("Editor reset centered OK");
  const historyKey = (redo = false, mac = false) => window.dispatchEvent(new KeyboardEvent("keydown",
    { key: "z", code: "KeyZ", ctrlKey: !mac, metaKey: mac, shiftKey: redo, cancelable: true }));
  const initialHints = trackpad.value;
  const hints = () => document.querySelector(".editor-shortcuts")!.textContent!;
  trackpad.value = true;
  await until(() => hints().includes("双指"));
  trackpad.value = false;
  await until(() => !/双指|捏合/.test(hints()));
  const wheelView = (init: WheelEventInit) => observerCanvas.dispatchEvent(
    new WheelEvent("wheel", { cancelable: true, bubbles: true, ...init }));
  const originalView = view.position.clone(), originalLook = view.quaternion.clone();
  wheelView({ deltaY: 100 });
  if (view.position.equals(originalView) || view.quaternion.angleTo(originalLook) > 1e-6)
    throw Error("Mouse wheel did not zoom");
  wheelView({ deltaX: 24, deltaY: 12 });
  if (view.quaternion.angleTo(originalLook) < 0.01) throw Error("Trackpad did not orbit");
  const rotated = view.quaternion.clone(), center = view.position.clone();
  wheelView({ deltaX: 8, deltaY: 11, shiftKey: true });
  const pan = view.position.clone().sub(center);
  const direction = view.getWorldDirection(center.clone());
  if (pan.length() < 0.001 || Math.abs(pan.dot(direction)) > 1e-6 || view.quaternion.angleTo(rotated) > 1e-6)
    throw Error("Trackpad did not pan");
  center.copy(view.position);
  wheelView({ deltaY: -3, ctrlKey: true });
  if (view.position.clone().sub(center).dot(direction) <= 0 || view.quaternion.angleTo(rotated) > 1e-6 ||
      !camera.matrixWorld.equals(cameraStart)) throw Error("Pinch zoom or camera isolation");
  center.copy(view.position);
  wheelView({ deltaY: 14, metaKey: true });
  if (view.position.clone().sub(center).dot(direction) >= 0 || view.quaternion.angleTo(rotated) > 1e-6 ||
      !camera.matrixWorld.equals(cameraStart)) throw Error("Command + trackpad zoom");
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "Numpad3" }));
  trackpad.value = initialHints;
  console.log("Trackpad orbit, pan, pinch, Command zoom and mouse wheel OK");
  const startTool = placement.tool.value;
  const startSize = placement.size.value;
  placement.size.value = startSize + 10;
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", altKey: true, cancelable: true }));
  if (placement.size.value !== startSize) throw Error("Editor Alt+S did not clear scale");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", cancelable: true }));
  if (placement.tool.value !== "scale") throw Error("Editor S shortcut");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  placement.tool.value = startTool;
  const walk = () => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Backquote", shiftKey: true }));
  const modelStart = turn.position.clone();
  const sendKey = (code: string, type = "keydown") =>
    window.dispatchEvent(new KeyboardEvent(type, { code, key: code.startsWith("Key") ? code.slice(3).toLowerCase() : code, cancelable: true }));
  const originalOffset = placement.offset.value.x;
  sendKey("KeyG");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "x", code: "KeyX" }));
  hoverAt(0.25, 0.5);
  hoverAt(0.35, 0.5);
  const movedOffset = placement.offset.value.x;
  if (movedOffset === originalOffset) throw Error("G X did not move model");
  sendKey("Enter");
  historyKey();
  await until(() => placement.offset.value.x === originalOffset);
  historyKey(true);
  await until(() => placement.offset.value.x === movedOffset);
  historyKey();
  await until(() => placement.offset.value.x === originalOffset);
  sendKey("KeyR");
  hoverAt(0.77, 0.75);
  sendKey("Escape");
  console.log("Keyboard transform, cancel and single-step undo OK");
  walk();
  for (const code of ["KeyW", "KeyS", "KeyA", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyQ", "KeyE"]) {
    const initial = view.position.clone();
    sendKey(code);
    await until(() => view.position.distanceTo(initial) > 0.0001);
    sendKey(code, "keyup");
  }
  const from = view.position.clone();
  sendKey("ArrowUp");
  sendKey("ArrowUp", "keyup");
  const normal = view.position.distanceTo(from);
  const nextStep = view.position.clone();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "w", code: "KeyW", shiftKey: true }));
  sendKey("KeyW", "keyup");
  if (Math.abs(view.position.distanceTo(nextStep) / normal - 3) > 0.001) throw Error("Shift acceleration");
  const released = view.position.clone();
  await new Promise(resolve => setTimeout(resolve, 120));
  if (!view.position.equals(released)) throw Error("Observer moved after keyup");
  sendKey("KeyW");
  const firstStep = view.position.clone();
  await until(() => view.position.distanceTo(firstStep) > 0.001);
  window.dispatchEvent(new Event("blur"));
  const stopped = view.position.clone();
  await new Promise(resolve => setTimeout(resolve, 150));
  if (!view.position.equals(stopped) || !camera.matrixWorld.equals(cameraStart) ||
      !turn.position.equals(modelStart) || placement.tool.value !== startTool) throw Error("Keyboard navigation isolation");
  for (const exit of ["Escape", "Enter", "left", "right", "unlock"]) {
    const beforeWalk = view.position.clone();
    const initialLook = view.quaternion.clone();
    walk();
    sendKey("KeyS");
    observerCanvas.dispatchEvent(new PointerEvent("pointermove", { movementX: 30, movementY: 12 }));
    const end = view.position.clone(), look = view.quaternion.clone();
    if (end.equals(beforeWalk) || look.equals(initialLook)) throw Error("Walk setup " + exit);
    if (exit === "unlock") document.dispatchEvent(new Event("pointerlockchange"));
    else if (exit === "left" || exit === "right") {
      const button = exit === "left" ? 0 : 2;
      observerCanvas.dispatchEvent(new PointerEvent("pointerdown", { button }));
      observerCanvas.dispatchEvent(new PointerEvent("pointerup", { button }));
    } else sendKey(exit);
    await new Promise(resolve => setTimeout(resolve, 100));
    if (!view.position.equals(end) || !view.quaternion.equals(look) || !camera.matrixWorld.equals(cameraStart))
      throw Error("Walk exit changed viewpoint " + exit);
  }
  console.log("Walk exits retain observer position and orientation OK");
  sendKey("Home");
  if (view.position.equals(stopped)) throw Error("Observer home");
  console.log("Observer keys, continuous movement, blur and home OK");
  click("select-camera");
  await until(() => !!document.querySelector("#focal-length"));
  /** Commit an inspector value as keyboard input would. */
  function setEditorField(label: string, value: string, scope = ".inspector") {
    const input = document.querySelector<HTMLInputElement>(scope + ' input[aria-label="' + label + '"]')!;
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.blur();
  }
  await editNumber("focal-length");
  const beforeTyping = view.position.clone();
  const field = document.querySelector<HTMLInputElement>("#focal-length input")!;
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", code: "ArrowLeft", bubbles: true }));
  if (!view.position.equals(beforeTyping)) throw Error("Field key moved observer");
  setEditorField("等效焦距", "36", ".camera-parameters");
  await until(() => camera.fov < 35);
  if (!camera.matrixWorld.equals(cameraStart)) throw Error("Focal change moved capture camera");
  historyKey();
  await until(() => camera.fov === 45);
  historyKey(true, true);
  await until(() => camera.fov < 35);
  click("reset-object");
  await until(() => camera.fov === 45);
  click("select-model");
  await until(() => !!document.querySelector("#focal-length"));
  const lights = () => document.querySelectorAll(".lamp-item").length;
  click("add-point");
  await until(() => lights() === 4 && !!document.querySelector("#lamp-power"));
  const colorPicker = document.querySelector(".inspector .n-color-picker")!;
  if (colorPicker.getBoundingClientRect().height !== 28) throw Error("Light color picker height");
  historyKey();
  await until(() => lights() === 3);
  historyKey(true);
  await until(() => lights() === 4);
  document.querySelectorAll<HTMLButtonElement>(".lamp-item")[3].click();
  await until(() => !!document.querySelector("#lamp-x"));
  await editNumber("lamp-x");
  setEditorField("X", "2.5", "#lamp-x");
  await until(() => turn.parent?.parent?.children.some((node) =>
    node.type === "PointLight" && node.position.x === 2.5) === true);
  const testLamp = turn.parent!.parent!.children.find((node) => node.type === "PointLight")!;
  const pointLight = testLamp as import("three").PointLight;
  historyKey(false, true);
  await until(() => testLamp.position.x !== 2.5);
  historyKey(true);
  await until(() => testLamp.position.x === 2.5);
  console.log("Undo/redo lens, light creation and position OK");
  for (const axis of ["x", "y", "z"] as const) {
    const handle = document.querySelector<HTMLElement>(".lamp-axis." + axis + " [role=slider]")!;
    const initial = pointLight.position[axis];
    handle.dispatchEvent(new FocusEvent("focus"));
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await until(() => pointLight.position[axis] > initial);
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    handle.blur();
    await until(() => Math.abs(pointLight.position[axis] - initial) < 0.01);
  }
  console.log("Light XYZ sliders update scene positions OK");
  const originalPower = pointLight.intensity;
  const originalColor = pointLight.color.clone();
  const originalPosition = pointLight.position.clone();
  const checks = document.querySelectorAll<HTMLElement>(".lamp-checks .n-checkbox");
  checks[3].click();
  await until(() => document.querySelector("#all-lamps")?.getAttribute("aria-checked") === "mixed");
  light.brightness = 40;
  light.azimuth = 15;
  light.warmth = 10;
  await until(() => keyLight.intensity < 0.6);
  if (!pointLight.visible || pointLight.intensity !== originalPower ||
      !pointLight.color.equals(originalColor) || !pointLight.position.equals(originalPosition))
    throw Error("Excluded lamp affected by group");
  light.brightness = 100;
  light.azimuth = 0;
  light.warmth = 0;
  await until(() => keyLight.intensity > 1);
  click("all-lamps");
  await until(() => document.querySelector("#all-lamps")?.getAttribute("aria-checked") === "true");
  click("all-lamps");
  await until(() => !!document.querySelector("#group-brightness button:disabled"));
  click("all-lamps");
  await until(() => !!document.querySelector("#group-brightness button:enabled"));
  click("lighting");
  const gainControl = document.querySelector<HTMLElement>("#group-brightness")!;
  gainControl.querySelector("button")!.click();
  await until(() => !!gainControl.querySelector("input"));
  gainControl.querySelectorAll("button")[1].click();
  await until(() => light.brightness === 101);
  setEditorField("亮度", "1.25", "#group-brightness");
  await until(() => light.brightness === 125 && !gainControl.querySelector("input"));
  gainControl.querySelector("button")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 1 }));
  if (Number(light.brightness) !== 125) throw Error("Wheel changed brightness");
  light.brightness = 100;
  click("lighting");
  const angleControl = document.querySelector<HTMLElement>("#group-azimuth")!;
  const numberButton = angleControl.querySelector("button")!;
  numberButton.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 100 }));
  window.dispatchEvent(new PointerEvent("pointermove", { clientX: 108 }));
  window.dispatchEvent(new PointerEvent("pointerup"));
  numberButton.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  await until(() => light.azimuth === 0.2 && numberButton.textContent?.trim() === "0.2");
  if (angleControl.querySelector("input")) throw Error("Drag opened numeric entry");
  numberButton.click();
  await until(() => !!angleControl.querySelector("input"));
  const angleDraft = angleControl.querySelector("input")!;
  angleDraft.value = "42";
  angleDraft.dispatchEvent(new Event("input", { bubbles: true }));
  angleDraft.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !angleControl.querySelector("input") && light.azimuth === 0.2);
  light.azimuth = 0;
  console.log("Lamp selection, entry, increment, wheel, drag and Escape OK");
  light.brightness = 0;
  await until(() => pointLight.intensity === 0 && keyLight.intensity === 0);
  light.brightness = 300;
  light.warmth = 30;
  light.azimuth = 30;
  await until(() => pointLight.intensity === originalPower * 3 &&
    !pointLight.color.equals(originalColor) && !pointLight.position.equals(originalPosition));
  light.brightness = 100;
  light.warmth = 0;
  light.azimuth = 0;
  await until(() => pointLight.position.distanceTo(originalPosition) < 1e-6);
  console.log("Group gain, color and rotation include edited lights OK");
  click("auto-light");
  await until(() => !testLamp.visible && !document.querySelector("#lamp-power"));
  if (Math.abs(testLamp.position.x - 2.5) > 1e-6 || lights() !== 4) throw Error("Manual light lost");
  click("sync-lamps");
  await until(() => testLamp.visible && !light.auto);
  if (Math.abs(testLamp.position.x - 2.5) > 1e-6 || keyLight.intensity !== (scene.getObjectByName("主光") as import("three").Light).intensity)
    throw Error("Lamp sync changed extra light or missed the key");
  click("auto-light");
  await until(() => !testLamp.visible);
  const row = document.querySelectorAll(".lamp-item")[3];
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 260 }));
  const deletion = () => Array.from(document.querySelectorAll<HTMLElement>(".n-dropdown-option-body"))
    .find((item) => item.textContent?.includes("删除光源"));
  await until(() => !!deletion());
  deletion()!.click();
  await until(() => lights() === 3 && !document.querySelector("#lamp-power"));
  if (turn.parent?.parent?.children.some((node) => node.type === "PointLight"))
    throw Error("Deleted point light still in capture scene");
  console.log("Editor light add, move and delete OK");
  await editNumber("move-x");
  setEditorField("X", "10", "#move-x");
  await until(() => Math.abs(placement.offset.value.x - 10) < 0.001);
  await editNumber("move-y");
  setEditorField("Y", "20", "#move-y");
  await until(() => placement.offset.value.y > 0);
  if (!ground.equals(placement.initialGround())) throw Error("World grid followed model");
  click("reset");
  click("add-point");
  await until(() => lights() === 4 && !!document.querySelector("#lamp-power"));
  await editNumber("lamp-power");
  setEditorField("强度", "3.5", "#lamp-power");
  await until(() => turn.parent?.parent?.children.some((node) =>
    node.type === "PointLight" && (node as import("three").PointLight).intensity === 3.5) === true);
  click("scene-editor");
  await until(() => !document.querySelector("#observer") && overlay.isConnected && !overlay.hidden);
  if (!placement.showGround.value || !overlay.getClientRects().length)
    throw Error("Preview grid missing on editor exit");
  console.log("Editor view, camera and shared placement OK");
  await selectPreview(1920);
  await selectPreview(640);
  if (document.querySelector("#tracking")!.closest("details") !== document.querySelector("#reset")!.closest("details") ||
      !document.querySelector("#reset")!.closest("details")!.open)
    throw Error("Unexpected placement or adjustment disclosure");
  shot.click();
  await until(() => !!document.querySelector("#next:enabled"));
  if (!overlay.hidden) throw Error("Editor overlay visible during review");
  if (currentVideo().srcObject || canvas.width !== 1920) throw Error("Offline capture");
  click("next");
  await until(() => !shot.disabled);
  const [offlinePhoto] = await (await fetch(photoURL(""))).json();
  const { exportShot: exportOffline } = await import("./sceneExport");
  await exportOffline(offlinePhoto, "gltf");
  console.log("Offline model capture and export OK");
  await selectPreview(1280);
  const initial = devices.value[2].value;
  await until(() => !open.disabled);
  if (currentVideo().srcObject || open.disabled) throw Error("Unexpected capture");
  placement.setOffset("x", 12);
  placement.setOffset("y", -6);
  click("scene-editor");
  await until(() => !!document.querySelector("#observer") && open.getClientRects().length > 0);
  const panel = document.querySelector("#placement-panel")!;
  const order = Array.from(panel.parentElement!.children, item =>
    item.matches("section") ? item.querySelector("h2")?.textContent : null).filter(Boolean);
  if (order.join() !== "相机,角色,场景,调整") throw Error("Sidebar order " + order);
  if (!panel.clientWidth ||
      !panel.querySelector("#tracking:disabled")) throw Error("Offline editor placement menu");
  const observer = document.querySelector("#observer");
  /** Choose a camera through the menu so reconnect remembers the explicit selection. */
  async function chooseDevice(index: number) {
    document.querySelector<HTMLElement>("#devices .n-base-selection")!.click();
    const option = () => Array.from(document.querySelectorAll<HTMLElement>(".n-base-select-option"))
      .find((item) => item.textContent?.trim() === devices.value[index].label);
    await until(() => !!option());
    option()!.click();
    await until(() => device.value === devices.value[index].value);
  }
  await chooseDevice(2);
  open.click();
  await until(() => plate.visible && !!document.querySelector("#stopCam:enabled"));
  click("stopCam");
  await until(() => !currentVideo().srcObject && !plate.visible && !plate.material.map);
  if (document.querySelector("#observer") !== observer || placement.offset.value.x !== 12)
    throw Error("Editor disconnect reset the viewport or model");
  console.log("Editor camera connect and disconnect OK");
  click("scene-editor");
  await until(() => !document.querySelector("#observer") && !!document.querySelector("#openCam:enabled"));
  click("openCam");
  await until(() => !!document.querySelector("#stopCam"));
  const stop = document.querySelector<HTMLButtonElement>("#stopCam")!;
  await until(() => !!currentVideo().srcObject && !stop.disabled);
  if (!placement.manual.value || placement.offset.value.x !== 12 || placement.offset.value.y !== -6)
    throw Error("Connecting camera lost manual placement");
  click("scene-editor");
  await until(() => !!document.querySelector("#observer"));
  await until(() => plate.visible && plate.material.map?.image === currentVideo());
  const corner = plate.localToWorld(plate.position.clone().set(0.5, 0.5, 0)).project(camera);
  if (Math.abs(corner.x - 1) > 1e-5 || Math.abs(corner.y - 1) > 1e-5 ||
      plate.parent === turn.parent?.parent) throw Error("Video plane framing or isolation");
  click("video-plane");
  await until(() => !plate.visible);
  click("video-plane");
  await until(() => plate.visible);
  console.log("Live video plane framing and toggle OK");
  document.querySelectorAll<HTMLButtonElement>(".lamp-item")[3].click();
  await until(() => !!document.querySelector("#remove-lamp"));
  click("remove-lamp");
  click("auto-light");
  await until(() => light.auto);
  click("select-camera");
  await until(() => !!document.querySelector("#manual-fov") && !!document.querySelector("#focal-length"));
  panel.querySelector("details")!.open = true;
  click("tracking");
  await until(() => placement.mode.value === "scan" && !!panel.querySelector("#tracking:enabled"));
  click("tracking");
  await until(() => placement.mode.value === "edit");
  if (placement.offset.value.x !== 12 || placement.offset.value.y !== -6) throw Error("Pause lost prior position");
  click("tracking");
  await until(() => placement.mode.value === "scan");
  click("scene-editor");
  await until(() => !document.querySelector("#observer"));
  if (!stage.querySelector("#preview-quality") || !stop.closest(".camera-row"))
    throw Error("Missing preview controls");
  if (
    document.querySelector("#lighting")?.closest("section")?.querySelector("h2")?.textContent !==
      "场景" ||
    document.querySelector("#devices")?.closest("section")?.querySelector("h2")?.textContent !==
      "相机"
  )
    throw Error("Control grouping");
  const settings = document.querySelector<HTMLElement>(".settings")!;
  const studio = document.querySelector<HTMLElement>(".studio")!;
  const cameraGroup = document.querySelector("#devices")!.closest("section")!;
  const groups = Array.from(settings.querySelectorAll("details"));
  for (const group of groups) group.open = false;
  const collapsedWidth = cameraGroup.clientWidth;
  for (const group of groups) group.open = true;
  if (!collapsedWidth || cameraGroup.clientWidth !== collapsedWidth)
    throw Error("Scrollbar changed settings width");
  for (const [width, height] of [[840, 600], [1180, 800], [1600, 1000]]) {
    studio.style.width = width + "px";
    studio.style.height = height + "px";
    for (const item of document.querySelectorAll(".studio .n-button, .studio .n-base-selection, .studio .number-control, .controls .n-radio-button")) {
      const height = item.getBoundingClientRect().height;
      if (height && Math.abs(height - 28) > 0.5) throw Error("Control height " + height + " " + item.outerHTML.slice(0, 100));
    }
    for (const toggle of document.querySelectorAll(".controls .n-switch__rail")) {
      const box = toggle.getBoundingClientRect();
      if (box.width && (box.width !== 36 || box.height !== 20)) throw Error("Switch dimensions");
    }
    const longRow = document.querySelector(".long-label")!;
    const toggle = longRow.querySelector(".n-switch")!.getBoundingClientRect();
    if (!toggle.width || Math.abs(toggle.right - longRow.getBoundingClientRect().right) > 1)
      throw Error("Device preference alignment");
    const aligned = [".camera-parameters .number-control", ".light-group .number-control",
      ".placement-field .number-control", ".character-field .n-select", "#idle", ".capture .n-radio-group"];
    const lefts = aligned.flatMap((selector) => Array.from(document.querySelectorAll(selector),
      (element) => element.getBoundingClientRect().left));
    if (Math.max(...lefts) - Math.min(...lefts) > 1) throw Error("Field alignment " + width + " " + lefts);
    for (const button of document.querySelectorAll(".number-control .drag-value")) {
      if (!button.clientWidth) continue;
      const range = document.createRange();
      range.selectNodeContents(button);
      const text = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      if (Math.abs(text.left + text.right - box.left - box.right) > 2 || box.width < 98)
        throw Error("Centered numeric field " + width + " " + box.width + " " + button.textContent);
    }
    const picker = document.querySelector("#devices")!.getBoundingClientRect();
    const disconnect = document.querySelector("#stopCam")!.getBoundingClientRect();
    if (Math.abs(picker.top - disconnect.top) > 2 || picker.right > disconnect.left ||
        !document.querySelector("#manual-fov")?.getClientRects().length)
      throw Error("Inline camera controls at " + width);
    const top = shot.getBoundingClientRect().top;
    settings.scrollTop = settings.scrollHeight;
    const bounds = shot.getBoundingClientRect();
    if (bounds.top !== top || bounds.bottom > height || settings.getBoundingClientRect().bottom > top)
      throw Error("Capture controls moved or clipped at " + width);
    settings.scrollTop = 0;
  }
  studio.style.removeProperty("width");
  studio.style.removeProperty("height");
  const first = (currentVideo().srcObject as MediaStream).getVideoTracks()[0];
  if (first.getSettings().deviceId !== initial) throw Error("Initial camera");
  const toggle = document.querySelector<HTMLButtonElement>("#guest")!;
  toggle.click();
  await until(() => guest.preview?.videoWidth === 1280);
  const mirror = guest.preview!;
  if (mirror.ownerDocument.body.children.length !== 1 || mirror.controls)
    throw Error("Guest controls");
  const id = devices.value[1].value;
  await chooseDevice(1);
  await until(() => !stop.disabled && first.readyState === "ended");
  const second = (currentVideo().srcObject as MediaStream).getVideoTracks()[0];
  if (second.getSettings().deviceId !== id) throw Error("device selection");
  const video = currentVideo();
  console.log("camera switch OK", video.videoWidth, video.videoHeight);
  const fallback = optics.manual;
  const expected =
    Math.round((3600 / Math.PI) * Math.atan(Math.tan(Math.PI / 8) * camera.aspect)) / 10;
  if (fallback !== expected) throw Error("Manual FOV precision");
  optics.manual = 90;
  await until(() => Math.abs(camera.fov - (360 / Math.PI) * Math.atan(1 / camera.aspect)) < 0.001);
  click("reset-manual-fov");
  await until(
    () =>
      Math.abs(
        camera.fov -
          (360 / Math.PI) * Math.atan(Math.tan((fallback * Math.PI) / 360) / camera.aspect),
      ) < 0.001,
  );
  const originalSettings = second.getSettings;
  const lensField = (id: string) => document.querySelector<HTMLButtonElement>("#" + id + " .drag-value")!;
  optics.auto = false;
  second.getSettings = () => ({ ...originalSettings.call(second), exposureCompensation: 1.5 });
  document.querySelectorAll<HTMLButtonElement>("#exposure .step-arrow")[1].click();
  await until(() => lensField("exposure").textContent?.trim() === "0.1");
  optics.auto = true;
  await until(() => lensField("exposure").disabled && lensField("exposure").textContent?.trim() === "1.5");
  if (lensField("balance").disabled || lensField("manual-fov").disabled) throw Error("Missing device values locked");
  second.getSettings = () => ({ ...originalSettings.call(second), colorTemperature: 5200, horizontalFieldOfView: 60 });
  await until(() => lensField("balance").disabled && lensField("balance").textContent?.trim() === "5200");
  if (lensField("exposure").disabled || !lensField("manual-fov").disabled || !lensField("focal-length").disabled)
    throw Error("Partial device lock");
  optics.auto = false;
  await until(() => !lensField("balance").disabled && optics.horizontal === fallback &&
    lensField("exposure").textContent?.trim() === "0.1");
  click("reset-exposure");
  second.getSettings = originalSettings;
  optics.auto = true;
  await until(() => optics.temperature === null && optics.horizontal === fallback);
  console.log("Partial device settings and manual restore OK");
  if (sony.value) {
    await until(() => !!document.querySelector("#connect-sony"));
    click("connect-sony");
    await until(() => optics.connected && optics.focal === 50);
    if (optics.source !== "手动") throw Error("Assumed sensor size");
    await editNumber("sensor-width");
    setEditorField("有效成像宽度", "36", "#sensor-width");
    await until(
      () => optics.source === "Sony SDK" && Math.abs(optics.horizontal - 39.59775) < 0.001,
    );
    optics.auto = false;
    await until(
      () =>
        Math.abs(
          camera.fov -
            (360 / Math.PI) * Math.atan(Math.tan((fallback * Math.PI) / 360) / camera.aspect),
        ) < 0.001,
    );
    click("reset-focal-length");
    await until(() => Math.abs(optics.horizontal - 39.59775) < 0.001);
    optics.manual = fallback;
    console.log("Sony test adapter, focal conversion and manual override OK");
  }
  second.stop();
  const source = document.createElement("canvas");
  source.width = 1280;
  source.height = 720;
  const c = source.getContext("2d")!;
  const marker = new Image();
  marker.src = markerURL;
  await marker.decode();
  video.srcObject = source.captureStream(30);
  setInterval(() => c.fillRect(0, 0, 2, 2), 60);
  c.fillStyle = "#ddd";
  c.fillRect(0, 0, 1280, 720);
  await video.play();
  // Swap opposing light gradients and verify that manual mode holds the measured settings.
  c.fillStyle = "#222";
  c.fillRect(0, 0, 1280, 720);
  c.fillStyle = "#efceaa";
  c.fillRect(0, 0, 640, 360);
  await until(
    () => light.warmth > 15 && light.azimuth < -20 && light.elevation > 45 && light.brightness < 95,
  );
  click("lighting");
  await until(() => !!document.querySelector("#auto-light"));
  click("auto-light");
  await until(() => !light.auto);
  const frozen = JSON.stringify(light);
  c.fillStyle = "#777";
  c.fillRect(0, 0, 1280, 720);
  c.fillStyle = "#abccef";
  c.fillRect(640, 360, 640, 360);
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (JSON.stringify(light) !== frozen) throw Error("Manual lighting drifted");
  click("auto-light");
  await until(
    () =>
      light.warmth < -10 && light.azimuth > 10 && light.elevation < 20 && light.brightness > 100,
  );
  click("lighting");
  c.fillStyle = "#ddd";
  c.fillRect(0, 0, 1280, 720);
  console.log("Automatic brightness, color, direction and manual hold OK");
  for (const wall of [true, false]) {
    wallMode.value = wall;
    if (wall) c.drawImage(marker, 565, 475, 150, 150);
    else {
      // Project horizontal scan lines of a tilted square onto the image.
      for (let i = 0; i < 200; i++) {
        const t = i / 200 - 0.5,
          scale = 1 / (1 - 0.16 * t);
        const y = 360 + (190 + 85 * t) * scale;
        c.drawImage(
          marker,
          0,
          (i * marker.height) / 200,
          marker.width,
          marker.height / 200,
          640 - 90 * scale,
          y,
          180 * scale,
          1.5,
        );
      }
    }
    await until(() => !shot.disabled);
    console.log("marker OK", wall);
    click("tracking");
    await until(() => mode.value === "edit");
    c.fillRect(0, 0, 1280, 720);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const placement = document.querySelector("#lock")!.closest("details")!;
    const summary = placement.querySelector("summary")!;
    summary.click();
    if (placement.open || shot.disabled) throw Error("Collapsed placement blocked capture");
    summary.click();
    if (!placement.open || mode.value !== "edit" || shot.disabled) throw Error("Lost placement");
    touch("down", 1, 100, 100);
    touch("move", 1, 110, 100);
    touch("down", 2, 210, 100);
    touch("move", 2, 230, 140);
    touch("up", 1, 110, 100);
    touch("up", 2, 230, 140);
    if (size.value <= 100 || turn.rotation.y === 0) throw Error("pinch/rotate");
    click("reset");
    click("lock");
    await until(() => mode.value === "locked");
    click("ground-grid");
    await until(() => !overlay.isConnected);
    click("ground-grid");
    await until(() => overlay.isConnected && !overlay.hidden);
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
    if (size.value !== 100 || turn.rotation.y !== 0) throw Error("locked scale");
    if (wall) {
      await selectPreview(640);
      if (currentVideo() !== video || mode.value !== "locked")
        throw Error("Preview lost pose or camera");
      console.log("640 px preview keeps framing and input");
      /** Choose a visible value in one of the independent character fields. */
      async function chooseCharacter(id: string, value: string) {
        document.querySelector<HTMLElement>("aside #" + id + " .n-base-selection")!.click();
        if (id === "motions") {
          const input = document.querySelector<HTMLInputElement>("#motions input")!;
          input.focus();
          input.value = value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const option = () =>
          Array.from(document.querySelectorAll<HTMLElement>(".n-base-select-option")).find((el) =>
            el.textContent?.includes(value),
          );
        await until(() => !!option());
        option()!.click();
      }
      await until(
        () => character.library.names.value.filter((n) => n.startsWith("站姿 ")).length === 20,
      );
      const motionInput = document.querySelector<HTMLInputElement>("#motion-file")!;
      const files = new DataTransfer();
      files.items.add(
        new File(
          [
            "Vocaloid Pose Data file\n\nsample.pmx;\n1;\nBone0{頭\n0.0,0.0,0.0;\n0.0,0.0,0.1,0.995;\n}\n",
          ],
          "sample.vpd",
        ),
      );
      files.items.add(new File([await (await fetch(standingURL)).blob()], "sample.vmd"));
      motionInput.files = files.files;
      motionInput.dispatchEvent(new Event("change"));
      await until(
        () =>
          character.pose.value.endsWith("sample.vmd") &&
          character.library.names.value.some((n) => n.endsWith("sample.vpd")),
      );
      if (character.library.message.value) throw Error(character.library.message.value);
      console.log("VMD and VPD imports OK");
      click("idle");
      if (restingFeet) {
        for (const pose of character.library.names.value.filter((name) => name.startsWith("站姿 "))) {
          character.pose.value = pose;
          character.update(performance.now(), false);
          if (footHeights().some((height, i) => Math.abs(height - restingFeet[i]) > 0.001))
            throw Error(pose + " foot height drift " + footHeights() + " vs " + restingFeet);
        }
        console.log("VRM feet grounded for all standing poses");
      }
      if (turn.getObjectByName("左足首D")) {
        const mesh = turn.children[0].children[0] as import("three").SkinnedMesh;
        const vertices = mesh.geometry.attributes.position;
        const sole = Array.from({ length: vertices.count }, (_, i) => i)
          .filter((i) => vertices.getY(i) < 0.15);
        const point = mesh.position.clone();
        const floor = Math.min(...sole.map((i) => vertices.getY(i)));
        if (!sole.length) throw Error("Missing PMX sole vertices");
        const standing = character.library.names.value.filter((name) => name.startsWith("站姿 "));
        for (const pose of [...standing, ...poseNames]) {
          character.pose.value = pose;
          character.update(performance.now(), false);
          mesh.updateMatrixWorld(true);
          for (const side of ["左", "右"]) {
            const heights = sole.filter((i) => (vertices.getX(i) > 0) === (side === "左"))
              .map((i) => mesh.getVertexPosition(i, point).y);
            if (!heights.length || !Number.isFinite(Math.min(...heights)) || Math.abs(Math.min(...heights) - floor) > 0.001)
              throw Error(pose + " " + side + " sole height " + Math.min(...heights) + " vs " + floor);
            const ankle = turn.getObjectByName(side + "足首")!;
            const shoe = turn.getObjectByName(side + "足首D")!;
            ankle.updateWorldMatrix(true, false);
            shoe.updateWorldMatrix(true, false);
            if (ankle.matrixWorld.elements.some((v, i) => Math.abs(v - shoe.matrixWorld.elements[i]) > 1e-5))
              throw Error(pose + " " + side + " ankle and shoe diverged");
          }
        }
        console.log("PMX soles grounded and ankle alignment OK for all built-in poses");
      }
      character.pose.value = "站姿 01";
      await new Promise((resolve) => setTimeout(resolve, 300));
      verifyArms();
      light.auto = false;
      light.brightness = 35;
      await new Promise((resolve) => setTimeout(resolve, 300));
      const dim = canvas.toDataURL();
      light.brightness = 135;
      await until(() => canvas.toDataURL() !== dim);
      const standing = canvas.toDataURL();
      character.pose.value = "站姿 12";
      await until(() => canvas.toDataURL() !== standing);
      verifyArms();
      light.auto = true;
      console.log("Standing poses and rendered lighting ready");
      const previousExpression = character.expression.value;
      await chooseCharacter("motions", "自然站立");
      await until(() => character.pose.value === "自然站立");
      if (character.expression.value !== previousExpression)
        throw Error("Motion changed expression");
      await chooseCharacter("expressions", "开怀笑");
      await until(
        () =>
          character.pose.value === "自然站立" &&
          character.expression.value === "开怀笑" &&
          !character.idle.value,
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      const frame = canvas.toDataURL();
      click("idle");
      await until(() => character.idle.value && canvas.toDataURL() !== frame);
      verifyArms();
      character.pose.value = "站姿 12";
      console.log("Character presets, expressions and idle motion OK");
    }
    const guestDoc = mirror.ownerDocument;
    const delays = document.querySelectorAll<HTMLElement>("aside label .n-radio-button");
    if (!wall) {
      click("direct");
      delays[delays.length - 1].click();
      await until(() => !!delays[delays.length - 1].querySelector("input:checked"));
      shot.click();
      await until(() => guestDoc.querySelector("[data-overlay]")?.textContent === "5");
      click("cancel");
      await until(() => !document.querySelector("#cancel"));
      delays[delays.length - 3].click();
      await until(() => !!delays[delays.length - 3].querySelector("input:checked"));
    }
    if (wall) {
      shot.click();
      await until(
        () =>
          document.querySelector(".countdown")?.textContent === "3" &&
          guestDoc.querySelector("[data-overlay]")?.textContent === "3",
      );

      await new Promise((resolve) => setTimeout(resolve, 300));
      const frame = canvas.toDataURL();
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (frame !== canvas.toDataURL()) throw Error("Countdown animation not frozen");
      console.log("Countdown freezes animation");
      click("cancel");
      await until(
        () => !document.querySelector(".countdown") && !guestDoc.querySelector("[data-overlay]"),
      );
    }
    shot.click();
    await until(
      () => !!document.querySelector("#next:not(:disabled)") && !!guestDoc.querySelector("canvas"),
    );
    const still = guestDoc.querySelector("canvas")!;
    if (still.width !== (wall ? 1280 : 1920)) throw Error("Shutter resolution");
    if (still.toDataURL() !== canvas.toDataURL()) throw Error("Guest review mismatch");
    if (wall) {
      const saved = canvas.toDataURL();
      c.fillStyle = "#336699";
      c.fillRect(0, 0, 1280, 720);
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (canvas.toDataURL() !== saved) throw Error("Review not frozen");
      click("retake");
      await until(() => !!document.querySelector("#cancel") && !guestDoc.querySelector("canvas"));
      await until(
        () =>
          !!document.querySelector("#next:not(:disabled)") && !!guestDoc.querySelector("canvas"),
      );
      if (
        canvas.toDataURL() === saved ||
        !document.querySelector(".proof")?.textContent?.includes("2")
      )
        throw Error("Retake stale");
      c.fillStyle = "#ddd";
      c.fillRect(0, 0, 1280, 720);
    }
    await until(() => document.querySelector("#history")!.textContent!.includes(wall ? "3" : "4"));
    click("next");
    await until(
      () => !document.querySelector(".proof") && !guestDoc.querySelector("[data-overlay]"),
    );
    if (mode.value !== "locked" || shot.disabled) throw Error("Next round lost framing");
    await until(() => canvas.width === 640);
    console.log("Native photo and preview restored", still.width, canvas.width);
    click("lock");
    await until(() => !!document.querySelector("#tracking:enabled"));
    click("tracking");
    await until(() => shot.disabled);
  }
  await selectPreview(1280);
  click("tracking");
  await until(() => !shot.disabled);
  canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
  if (size.value >= 100) throw Error("Manual scale");
  click("reset");
  const number = document.querySelector<HTMLButtonElement>("#model-size button")!;
  number.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 10 }));
  window.dispatchEvent(new PointerEvent("pointermove", { clientX: 50 }));
  window.dispatchEvent(new PointerEvent("pointerup", { clientX: 50 }));
  await until(() => size.value === 110);
  if (document.querySelector(".placement-field [role=slider]") ||
      document.querySelector("#model-size .unit")?.textContent !== "%")
    throw Error("Unexpected adjustment slider or size unit");
  await editNumber("rotate-x");
  setEditorField("X", "-12.35", "#rotate-x");
  await until(() => placement.angles.value.x === -12.4);
  const rotateButton = document.querySelector<HTMLButtonElement>("#rotate-x button")!;
  rotateButton.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -1 }));
  if (placement.angles.value.x !== -12.4) throw Error("Wheel changed rotation");
  if (document.querySelector("#rotate-x .unit")?.textContent !== "°")
    throw Error("Missing external degree unit");
  console.log("Placement click, wheel, drag and external units OK");
  const native = await fetch(photoURL("cursor-wrap?edge=right"), { method: "POST" });
  if (!native.ok || (await native.json()) !== false) throw Error("Cursor module failed");
  for (const direction of [-1, 1]) {
    const delta = dragDelta(direction * (8 - 1919 + 12), 1920, direction);
    if (delta !== direction * 12 || dragDelta(-direction * 3, 1920, direction) !== -direction * 3)
      throw Error("Cursor wrap discontinuity");
  }
  console.log("Numeric drag and cursor wrap OK");
  click("reset");
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + rect.width / 2,
    y = rect.top + rect.height / 2;
  const h = Math.min(rect.height, (rect.width * 9) / 16);
  for (const tool of ["translate", "rotate", "scale"] as const) {
    const key = { translate: "g", rotate: "r", scale: "s" }[tool];
    window.dispatchEvent(new KeyboardEvent("keydown", { key }));
    if (placement.tool.value !== tool) throw Error("Shortcut " + key);
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (document.querySelectorAll(".placement-field .drag-value:enabled").length !== 7)
      throw Error("Preview mode hid placement inputs");
    const offset = tool === "rotate" ? 0.15 : 0.09;
    touch("down", 8, x + offset * h, y);
    touch("move", 8, x + 0.19 * h, y - 0.06 * h);
    touch("up", 8, x + 0.19 * h, y - 0.06 * h);
    if (tool === "translate" && turn.position.x <= 0) throw Error("Translation handle");
    if (tool === "rotate" && turn.quaternion.w === 1) throw Error("Rotation ring");
    if (
      tool === "scale" &&
      (size.value <= 100 || turn.scale.x !== turn.scale.y || turn.scale.y !== turn.scale.z)
    )
      throw Error("Scale handle");
    console.log(tool, "handle OK");
    click("reset");
  }
  const initialRotation = turn.quaternion.clone();
  placement.setAngle("x", -12.35);
  placement.setAngle("y", 45);
  placement.setAngle("z", 10);
  const adjustedRotation = turn.quaternion.clone();
  if (placement.angles.value.x !== -12.4 || adjustedRotation.equals(initialRotation))
    throw Error("Manual rotation");
  placement.setDepth(175);
  if (Number(placement.depth.value) !== 175) throw Error("Extended placement depth");
  size.value = 135;
  click("reset-translate");
  if (placement.depth.value || size.value !== 135 || !turn.quaternion.equals(adjustedRotation))
    throw Error("Move reset changed rotation or scale");
  placement.setDepth(30);
  click("reset-rotate");
  if (!turn.quaternion.equals(initialRotation) || size.value !== 135 || Number(placement.depth.value) !== 30)
    throw Error("Rotation reset changed position or scale");
  click("reset-scale");
  if (Number(size.value) !== 100 || Number(placement.depth.value) !== 30) throw Error("Scale reset");
  click("tracking");
  await until(() => shot.disabled);
  console.log("Frozen pose, gestures, lock and manual placement OK");
  // Exercise the same file input as a user-provided GLB.
  const T = await import("three");
  const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
  const model = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ color: 0xff0000 }));
  const bytes = await new GLTFExporter().parseAsync(model, { binary: true });
  const input = document.querySelector<HTMLInputElement>("input[accept*=glb]")!;
  const data = new DataTransfer();
  data.items.add(new File([bytes as ArrayBuffer], "test.glb"));
  input.files = data.files;
  input.dispatchEvent(new Event("change"));
  wallMode.value = true;
  c.drawImage(marker, 565, 475, 150, 150);
  await until(() => !shot.disabled);
  const sample = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  await until(() => {
    sample.drawImage(
      document.querySelector("main canvas") as HTMLCanvasElement,
      640,
      400,
      1,
      1,
      0,
      0,
      1,
      1,
    );
    const [r, g, b] = sample.getImageData(0, 0, 1, 1).data;
    return r > 240 && g < 15 && b < 15;
  });
  await until(() => {
    sample.drawImage(mirror, 640, 400, 1, 1, 0, 0, 1, 1);
    const [r, g, b] = sample.getImageData(0, 0, 1, 1).data;
    return r > 200 && g < 50 && b < 50;
  });
  const copy = (mirror.srcObject as MediaStream).getVideoTracks()[0];
  toggle.click();
  if (copy.readyState !== "ended" || !video.srcObject?.active) throw Error("Guest cleanup");
  console.log("Guest live pixels, switch and close OK");
  console.log("GLB OK");
  const liveVideo = currentVideo().srcObject;
  click("live-model");
  const resetModel = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".n-dropdown-option-body")).find(
      (el) => el.textContent === "内置模型",
    );
  await until(() => !!resetModel());
  resetModel()!.click();
  await until(() => character.available.value && !stop.disabled);
  if (currentVideo().srcObject !== liveVideo) throw Error("Camera restarted on model reset");
  console.log("Live model reset OK");
  await until(() => !guest.active.value);
  await new Promise((resolve) => setTimeout(resolve, 300));
  toggle.click();
  await until(() => guest.preview?.videoWidth === 1280);
  stop.click();
  await until(
    () =>
      !guest.active.value &&
      getComputedStyle(canvas).visibility !== "hidden" &&
      stage.clientWidth > 0 &&
      !!document.querySelector("#openCam") &&
      mode.value === "edit" &&
      !document.querySelector("#guest"),
  );
  if (video.srcObject) throw Error("Input not released");
  console.log("Preview stop closes guest and returns to manual placement");
  const vrm = new DataTransfer();
  const asset = await fetch((await import("./darkness.vrm?url")).default);
  vrm.items.add(new File([await asset.blob()], "test.vrm"));
  input.files = vrm.files;
  input.dispatchEvent(new Event("change"));
  await until(() => character.available.value && document.body.innerText.includes("test.vrm"));
  await restoreSelection();
  if (
    !character.available.value ||
    document.querySelector("#current-model")?.textContent !== "test.vrm"
  )
    throw Error("Lost imported avatar");
  click("builtin");
  await until(
    () =>
      document.querySelector("#current-model")?.textContent === "ダークネス渋" &&
      !!document.querySelector("#builtin:disabled"),
  );
  await restoreSelection();
  if (document.querySelector("#current-model")?.textContent !== "ダークネス渋")
    throw Error("Lost built-in preference");
  click("model-history");
  const oldModel = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".n-dropdown-option-body")).find(
      (el) => el.textContent === "test.glb",
    );
  await until(() => !!oldModel());
  if (Array.from(document.querySelectorAll(".n-dropdown-option-body")).some(
    (option) => /内置模型|导入新模型/.test(option.textContent ?? ""),
  )) throw Error("Duplicate action in recent models");
  oldModel()!.click();
  await until(() => document.querySelector("#current-model")?.textContent === "test.glb");
  await restoreSelection();
  if (
    character.available.value ||
    document.querySelector("#current-model")?.textContent !== "test.glb"
  )
    throw Error("Lost historical model");
  console.log("Historical GLB selection and restore OK");
  console.log("VRM import and bundled avatar restore OK");
  await until(() => !oldModel());
  click("history");
  await until(
    () =>
      document.querySelectorAll(".gallery img").length === 4 &&
      document.querySelector<HTMLImageElement>(".gallery img")!.naturalWidth === 340,
  );
  const sceneButton = document.querySelector<HTMLButtonElement>(".export-scene")!;
  const options = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".n-dropdown-option-body"));
  /** Exercise the same overflow menu as the operator for every download type. */
  async function choose(label: string) {
    await until(() => !options().length && !sceneButton.disabled);
    sceneButton.click();
    await until(() => options().length === 8);
    if (options()[0].textContent !== "下载" || options()[1].textContent !== "下载（无模型）")
      throw Error("Download order");
    const row = options().find((el) => el.textContent === label)!;
    row.click();
    await new Promise((resolve) => queueMicrotask(() => resolve(null)));
    const spinning = document.querySelectorAll('.photo-action[aria-busy="true"]');
    if (
      spinning.length !== 1 ||
      spinning[0].textContent !== label ||
      !spinning[0].querySelector(".n-spin")
    )
      throw Error("Missing row spinner: " + label);
    await until(() => !options().length && !sceneButton.disabled);
    if (document.querySelector(".history-error") || document.body.innerText.includes("已请求系统"))
      throw Error("Unexpected action message");
  }
  await choose("下载");
  await choose("下载（无模型）");
  const reveal = /Mac/i.test(navigator.platform)
    ? "在 Finder 中显示项目文件"
    : "在文件资源管理器中显示项目文件";
  await choose(reveal);
  await choose("打开 GLB");
  await choose("打开 glTF");
  await choose("打开 glTF");
  await choose(reveal);
  await choose("3D 场景 · GLB");
  console.log("History menu, downloads and project reopen OK");
  if (sony.value) {
    const { exportShot } = await import("./sceneExport");
    const url = new URL(document.querySelector<HTMLImageElement>(".gallery img")!.src);
    const name = url.pathname.slice(1);
    for (const format of ["gltf", "zip"] as const) await exportShot(name, format);
    console.log("Original, glTF and scene package exports OK");
  }
  console.log("Historical scene export OK");
  document.querySelector<HTMLImageElement>(".gallery img")!.click();
  await until(() => Array.from(document.images).some((img) => img.naturalWidth === 1920));
  console.log("History thumbnails and original OK");
  console.log("PASS");
}
