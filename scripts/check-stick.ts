import { isDeepStrictEqual } from "node:util";
import { Page, withChrome } from "./browser.ts";
import { freshMemberId } from "./dev-session.ts";
import { check, sleep } from "./peer.ts";
import { enter, verifyStop, you } from "./walk-screen.ts";

async function walk(page: Page, other: Page) {
  await other.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  check(await other.evaluate<boolean>('!document.querySelector("#stick").offsetWidth'), "マウスでは出ない");
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  let x = 0, y = 0;
  for (const [width, height] of [[375, 667], [390, 844]] as const) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
    await sleep(300);
    const box = await page.evaluate<{right: number; bottom: number; width: number; top: number; edge: number}>(`(() => {
      const stick = document.querySelector("#stick").getBoundingClientRect();
      const map = document.querySelector("#minimap").getBoundingClientRect();
      return {right:stick.right, bottom:stick.bottom, width:stick.width, top:map.top, edge:map.right};
    })()`);
    check(box.width === 120 && box.right === box.edge && box.bottom < box.top, `${width} px で全体マップの上に収まる`);
    x = box.right - 60;
    y = box.bottom - 60;
    if (process.env.STICK_SHOTS) await page.screenshot(`${process.env.STICK_SHOTS}/stick-${width}.png`, width, height);
  }
  // 船着場の北は海なので、斜めに歩ける通りまで進む。
  for (const type of ["keyDown", "keyUp"]) {
    await page.send("Input.dispatchKeyEvent", { type, code: "ArrowRight", key: "ArrowRight" });
    await page.next("moved");
    if (type === "keyDown") await sleep(2070);
  }
  await sleep(300);
  const before = page.movesSent;
  const touch = (type: string, dx = 0, dy = 0) => page.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: x + dx, y: y + dy }],
  });
  async function motion() {
    const moved = await page.next("moved");
    check(moved !== undefined && (await other.next("moved", 2000, m => isDeepStrictEqual(m, moved))) !== undefined, "別の画面にも同じ道が届く");
    return moved.motion.path;
  }
  await touch("touchStart");
  await touch("touchMove", 30, -30);
  const [a, b] = await motion();
  check(b !== undefined && b.x > a.x && b.x - a.x === a.y - b.y, "右上に歩く");
  await sleep(300);
  await touch("touchMove", 45, 0);
  const path = await motion();
  check(path.some((p, i) => i && p.y === path[i - 1]!.y && p.x > path[i - 1]!.x), "右に曲がる");
  await sleep(220);
  await touch("touchEnd");
  const stop = (await motion()).at(-1)!;
  check(stop.y < a.y && stop.x > a.x && stop.x < path.at(-1)!.x, "離すと途中で止まる");
  await verifyStop(page, other, stop);
  check(page.movesSent === before + 3, "倒す、曲げる、離すで move は計 3 通");
}

await withChrome("stick", async port => {
  const page = await enter(port, you);
  await withChrome("watch", async second => walk(page, await enter(second, freshMemberId())));
});
