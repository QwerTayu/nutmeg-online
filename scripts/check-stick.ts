import { isDeepStrictEqual } from "node:util";
import { Page, withChrome } from "./browser.ts";
import { freshMemberId } from "./dev-session.ts";
import { check, sleep } from "./peer.ts";
import { OUTDOOR } from "./town.ts";
import { delayedWalk, enter, verifyStop, you } from "./walk-screen.ts";

// 2 周目に、出発のマスを画面に入れるために近づく回数の上限。1 回近づくと、出発のマスまで約 3 マス縮まる。歩ける右の端
// （x 48）は出発のマスから 27 マスなので、1 周目に右の端まで行っていても、10 回あれば入る。
const APPROACH_STEPS = 10;

async function walk(page: Page, other: Page) {
  await other.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  check(await other.evaluate<boolean>('!document.querySelector("#stick").offsetWidth'), "マウスでは出ない");
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const reload = async () => {
    await page.loading(() => page.send("Page.reload"));
    check(!!await page.next("snapshot") && await page.waitFor("window.avatarsOnScreen?.().length"), "町に入った");
  };
  await reload();
  const hint = 'document.querySelector("#stick-hint").offsetWidth > 0';
  const hidden = '!document.querySelector("#stick").offsetWidth';
  check(await page.evaluate<boolean>(hint + " && " + hidden), "初回は案内だけが出る");
  let x = 195, y = 422;
  const touch = (type: string, dx = 0, dy = 0) => page.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: x + dx, y: y + dy }],
  });
  async function motion() {
    const moved = await page.next("moved");
    check(moved !== undefined && (await other.next("moved", 2000, m => isDeepStrictEqual(m, moved))) !== undefined, "別の画面にも同じ道が届く");
    return moved.motion.path;
  }
  const tap = async () => {
    await touch("touchStart");
    await touch("touchEnd");
    await sleep(150);
  };
  await tap();
  await touch("touchStart");
  await sleep(350);
  await touch("touchEnd");
  await sleep(150);
  check(page.movesSent === 0, "タップと長押しでは歩かない");

  await delayedWalk(page, other, async () => {
    await touch("touchStart");
    await touch("touchMove", 45, 0);
  }, () => touch("touchEnd"));

  type Tile = { x: number; y: number };
  const onScreen = (tile: Tile) => page.evaluate<{ x: number; y: number }>(`window.tileOnScreen(${JSON.stringify(tile)})`);
  // 自分の丸が tile の上に描かれるまで待つ。
  const reach = (tile: Tile) => page.waitFor(`(() => {
    const body = window.avatarsOnScreen().find(a => a.memberId === "${you}")?.body;
    const target = window.tileOnScreen(${JSON.stringify(tile)});
    return body && Math.hypot(body.x - target.x, body.y - target.y) < 1;
  })()`, 10000);

  async function destination(tx: number, ty: number) {
    await page.click("#minimap");
    const point = await page.evaluate<{ x: number; y: number }>(`(() => {
      const r = document.querySelector("#chart canvas").getBoundingClientRect();
      return {x:r.left + r.width * (${tx} + .5) / ${OUTDOOR.width}, y:r.top + r.height * (${ty} + .5) / ${OUTDOOR.height}};
    })()`);
    x = point.x;
    y = point.y;
    await tap();
    const goal = (await motion()).at(-1)!;
    check(goal.x === tx && goal.y === ty, "全体マップのタップで行き先を選べる");
    check(await reach(goal), "行き先に着いた");
    await verifyStop(page, other, goal);
  }
  // 遅れを入れて歩いた直後は、全体マップの自分の点が次の目的地に重なる。
  await destination(30, 36);
  // スティックを倒し始めるマス。右上に歩いてから右に曲がり、離すまで歩き続けられるように、右上に 2 マス歩いても右が長く開いた
  // 段（y 36・37）にいるマスにする。y 35 は x 24 から壁なので、y 36 から始めると、右に曲がった道が約 0.3 秒で壁に着き、
  // 画面が遅れると離す前に止まってしまう（止まっていれば、離しても move は出ない）。
  const from = { x: 21, y: 38 };
  for (const center of [[195, 422], [48, 660]] as const) {
    if (center[0] === 195) {
      await destination(from.x, from.y);
    } else {
      // 全体マップでは自分の点が出発地点に重なる。
      // 離すのが遅れると、1 周目は右に遠くまで歩き、出発のマスが画面の外に出て、押しても当たらない。そのときは先に、
      // 出発のマスと同じ段で、画面の端から 1.5 マス内側に映るマスへ歩く。歩くとカメラが自分を追うので、着いても出発の
      // マスが画面の外に残ることがある。着くたびに測り直し、出発のマスが画面の端から 1 マス以上内側に映るまで近づいてから押す。
      const width = await page.evaluate<number>("innerWidth");
      for (let steps = 0; ; steps++) {
        const start = await onScreen(from);
        const tilePx = (await onScreen({ x: from.x + 1, y: from.y })).x - start.x;
        if (start.x >= tilePx && start.x <= width - tilePx) break;
        if (steps === APPROACH_STEPS) throw new Error(`${APPROACH_STEPS} 回近づいても、出発のマスが画面に入らない`);
        const inside = Math.min(Math.max(start.x, tilePx * 1.5), width - tilePx * 1.5);
        const near = { x: from.x + Math.round((inside - start.x) / tilePx), y: from.y };
        await page.tap(await onScreen(near));
        if (await page.next("moved") === undefined || !await reach(near)) {
          throw new Error(`出発のマスが画面に入る ${JSON.stringify(near)} まで歩けない`);
        }
      }
      await page.tap(await onScreen(from));
      const goal = (await motion()).at(-1)!;
      check(goal.x === from.x && goal.y === from.y, "マウスのクリックで出発地点に戻る");
      await verifyStop(page, other, goal);
    }
    [x, y] = center;
    const before: number = page.movesSent;
    await touch("touchStart");
    check(await page.evaluate<boolean>(`(() => {
      const r = document.querySelector("#stick").getBoundingClientRect();
      return r.width === 120 && r.left + 60 === ${x} && r.top + 60 === ${y};
    })()`), "指の位置が中心になる");
    await touch("touchMove", 30, -30);
    const [a, b] = await motion();
    check(b !== undefined && b.x > a.x && b.x - a.x === a.y - b.y, "右上に歩く");
    check(!await page.evaluate<boolean>(hint), "歩き始めると案内が消える");
    if (process.env.STICK_SHOTS && x === 195) await page.screenshot(`${process.env.STICK_SHOTS}/stick-390.png`);
    await sleep(220);
    await touch("touchMove", 45, 0);
    const path = await motion();
    check(path.some((p, i) => i && p.y === path[i - 1]!.y && p.x > path[i - 1]!.x), "右に曲がる");
    await sleep(220);
    await touch("touchEnd");
    const stop = (await motion()).at(-1)!;
    check(stop.y < a.y && stop.x > a.x && stop.x < path.at(-1)!.x, "離すと途中で止まる");
    await verifyStop(page, other, stop);
    check(page.movesSent === before + 3, "倒す、曲げる、離すで move は計 3 通");
    check(await page.evaluate<boolean>(hidden), "離すと台が消える");
  }
  await touch("touchStart");
  await page.click("#menu-button");
  check(await page.waitFor(hidden), "メニューを開くと台が消える");
  await touch("touchEnd");
  await page.click("#menu-button");
  await destination(21, 20);
  // 新しい町でもスクロールできるよう、読み直した画面にだけ速報を足す。
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.WebSocket = class extends WebSocket {
      addEventListener(type, listener, options) {
        if (type !== "message") return super.addEventListener(type, listener, options);
        super.addEventListener(type, event => {
          const data = JSON.parse(event.data);
          if (data.t !== "snapshot") return listener.call(this, event);
          data.news = Array.from({length:10}, (_,id) => ({id,at:Date.now(),text:"広場の速報 " + id}));
          listener.call(this, new MessageEvent(type, {data:JSON.stringify(data)}));
        }, options);
      }
    }`,
  });
  await reload();
  check(!await page.evaluate<boolean>(hint), "次の入町では案内が出ない");
  const before: number = page.movesSent;
  const monitor = await page.evaluate<{ left: number; right: number; bottom: number }>("window.plazaOnScreen().monitor");
  x = (monitor.left + monitor.right) / 2;
  y = monitor.bottom - 20;
  await touch("touchStart");
  check(await page.evaluate<boolean>(hidden), "モニターでは台が出ない");
  await touch("touchMove", 0, -70);
  await touch("touchEnd");
  check(await page.waitFor("window.plazaOnScreen().monitor.scroll.offset > 0") && page.movesSent === before, "速報だけが流れる");
  await page.tap(await page.evaluate<{ x: number; y: number }>("window.tileOnScreen({x:22,y:20})"));
  check((await motion()).at(-1)?.x === 22, "マウスのクリックで歩く");
}

await withChrome("stick", async port => {
  const page = await enter(port, you);
  await withChrome("watch", async second => walk(page, await enter(second, freshMemberId())));
});
