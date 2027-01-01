import { controls } from "./controls";
import { fov } from "./turn";

const PICTURE = "/lookout.webp";
// 読めなかったときに、前に読み始めてから、もう一度読みにいくまでの時間（ms）。
export const RETRY_MS = 3000;
let image: HTMLImageElement | undefined, asked = 0;
// 1 周分の絵が読めているか。まだなら読みにいく。階段の部屋と見晴らし台にいる間、毎フレーム呼ぶ。
export function loadPicture(now = performance.now()): boolean {
  if (image?.complete && image.naturalWidth > 0) return true;
  if (!image || (image.complete && now - asked >= RETRY_MS)) {
    asked = now;
    image = new Image();
    image.src = PICTURE;
  }
  return false;
}

// 絵の左端が北。高さに対して 6 倍の幅で、横にも縦にも 1 度あたり同じ長さ。
export function picture(parent: HTMLElement, down: () => void) {
  const surface = document.createElement("div");
  surface.style.cssText =
    "position:absolute;inset:0;background-repeat:repeat-x;background-position:center";
  surface.style.backgroundColor = "var(--nm-role-surface-well)";
  parent.append(surface);
  // 画面が隠れて高さが 0 の間は、なぞっても動かさない。
  const degrees = () => surface.clientHeight && fov(surface.clientWidth / surface.clientHeight) / surface.clientHeight;
  const ui = controls(surface, degrees, down);
  let heading = 180;
  function frame(ms: number) {
    if (!surface.style.backgroundImage && loadPicture()) surface.style.backgroundImage = `url(${PICTURE})`;
    if (!surface.clientHeight) return;
    const { yaw } = ui.frame(ms);
    heading = yaw;
    const width = 360 / degrees();
    surface.style.backgroundSize = width + "px auto";
    surface.style.backgroundPosition = surface.clientWidth / 2 - (width * yaw) / 360 + "px center";
  }
  frame(0);
  return {
    frame,
    talk: ui.talk,
    yaw: () => heading,
    dispose() {
      ui.dispose();
      surface.remove();
    },
  };
}
