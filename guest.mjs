import { screen, shell } from "electron";
import { modelTerms, poseSource } from "./apps/desktop/assetLinks.mjs";

/** Place the guest view on a separate display, or leave a movable rehearsal window. */
export function configureGuest(operator, test) {
  let guest;
  operator.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === modelTerms || url === poseSource) {
      if (!test) void shell.openExternal(url).catch(console.error);
      return { action: "deny" };
    }
    if (url !== "about:blank" || frameName !== "mmf-guest" || guest) return { action: "deny" };
    const home = screen.getDisplayMatching(operator.getBounds());
    const target = screen.getAllDisplays().find((display) => display.id !== home.id);
    const bounds = target ? target.bounds : { width: 800, height: 490 };
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        ...bounds,
        frame: !target,
        autoHideMenuBar: true,
        backgroundColor: "#000000",
        show: !test,
        title: "MikuMikuFrame · 访客屏",
        webPreferences: { backgroundThrottling: false },
      },
    };
  });
  operator.webContents.on("did-create-window", (child) => {
    guest = child;
    child.setMenuBarVisibility(false);
    child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    child.webContents.on("will-navigate", (e) => e.preventDefault());
    child.webContents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      if (input.key === "Escape") child.close();
      if (input.key === "F11") {
        event.preventDefault();
        child.setFullScreen(!child.isFullScreen());
      }
    });
    child.once("closed", () => {
      guest = undefined;
    });
  });
  operator.on("closed", () => guest?.close());
}
