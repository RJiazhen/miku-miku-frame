import { screen, BrowserWindow } from "electron";
import koffi from "koffi";

/** Load only the OS functions needed for horizontal wrapping during a held drag. */
function nativeCursor() {
  if (process.platform === "darwin") {
    const cg = koffi.load("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics");
    const point = koffi.struct("MMFPoint", { x: "double", y: "double" });
    const held = cg.func("bool CGEventSourceButtonState(int, uint32_t)");
    const warp = cg.func("CGWarpMouseCursorPosition", "int", [point]);
    return (target) => held(0, 0) && warp(target) === 0;
  }
  if (process.platform === "win32") {
    const user = koffi.load("user32.dll");
    const held = user.func("short GetAsyncKeyState(int)");
    const warp = user.func("int SetCursorPos(int,int)");
    return (target) => {
      if (!(held(1) & 0x8000)) return false;
      const { x, y } = screen.dipToScreenPoint(target);
      return !!warp(x, y);
    };
  }
  return () => false;
}
const move = nativeCursor();

/** Accept only an edge direction. Never accept renderer-provided desktop coordinates. */
export function wrapCursor(side) {
  const owner = BrowserWindow.getFocusedWindow();
  if (!owner || owner.getParentWindow()) return false;
  const position = screen.getCursorScreenPoint();
  const { x, width } = screen.getDisplayNearestPoint(position).bounds;
  const right = x + width - 1;
  if (side === "right" && position.x >= right - 2)
    return move({ x: position.x - (width - 9), y: position.y });
  if (side === "left" && position.x <= x + 2)
    return move({ x: position.x + (width - 9), y: position.y });
  return false;
}
