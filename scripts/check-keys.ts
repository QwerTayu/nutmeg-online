import { isDeepStrictEqual } from "node:util";
import { distance, positionAt } from "../shared/src/motion.ts";
import { Page, withChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";
import { TOWN } from "./town.ts";

const town = freshTown();
const url = process.env.HARBOR_URL ?? "http://localhost:5173";
const you = freshMemberId();

async function enter(port: number, memberId: typeof you) {
  const page = await Page.open(port);
  const session = signedSession({ memberId, login: "octocat", name: "旅人" });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const) {
    await page.send("Network.setCookie", { name, value, url, httpOnly: true });
  }
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.WebSocket = class extends WebSocket {
      addEventListener(type, listener, options) {
        if (type !== "message") return super.addEventListener(type, listener, options);
        super.addEventListener(type, event => {
          if (window.moveDelay && typeof event.data === "string" && event.data.includes('"moved"')) {
            window.delayedMoves++;
            setTimeout(() => listener.call(this, event), window.moveDelay);
          } else listener.call(this, event);
        }, options);
      }
    }`,
  });
  await page.loading(() => page.send("Page.navigate", { url }));
  check((await page.next("snapshot")) !== undefined && await page.waitFor("window.avatarsOnScreen?.().length && !window.arrivalOnScreen()", 10000), "船から降りた");
  return page;
}

async function verifyStop(page: Page, other: Page, tile: typeof TOWN.spawn.tile) {
  await sleep(500);
  const observer = await Peer.connect(process.env.SYNC_URL ?? "ws://127.0.0.1:8787", "確認", freshMemberId(), { town });
  const motion = (await observer.next("snapshot")).members.find(m => m.memberId === you)?.motion;
  await observer.close();
  const last = motion?.path.at(-1);
  check(last?.x === tile.x && last.y === tile.y, "サーバーの停止先が一致する");
  for (const screen of [page, other]) {
    check(await screen.waitFor(`(() => {
      const body = window.avatarsOnScreen().find(a => a.memberId === "${you}")?.body;
      const goal = window.tileOnScreen(${JSON.stringify(tile)});
      return body && Math.hypot(body.x - goal.x, body.y - goal.y) < 1;
    })()`), "画面の丸が停止先にいる");
  }
}

async function walk(page: Page, other: Page) {
  const key = (type: "keyDown" | "keyUp", code: string, autoRepeat = false) =>
    page.send("Input.dispatchKeyEvent", { type, code, key: code === "KeyS" ? "s" : code, autoRepeat });
  await key("keyDown", "ArrowRight");
  check((await page.next("moved")) !== undefined, "右に歩き始めた");
  await sleep(620);
  await key("keyDown", "ArrowRight", true);
  await key("keyUp", "ArrowRight");
  const stopped = await page.next("moved");
  const tile = stopped?.motion.path.at(-1);
  check(tile !== undefined && tile.x > TOWN.spawn.tile.x && Number(page.movesSent) === 2, "長押しと停止で move は計 2 通");
  await verifyStop(page, other, tile);
  let x = tile.x;
  for (const delay of [0, 300]) {
    await page.evaluate(`window.delayedMoves = 0; window.moveDelay = ${delay}`);
    const before = page.movesSent;
    await key("keyDown", "ArrowRight");
    await sleep(40);
    await key("keyUp", "ArrowRight");
    await page.next("moved");
    const end = (await page.next("moved"))?.motion.path.at(-1);
    check(end !== undefined && end.x > x && end.x < x + 0.5 && end.y === tile.y && page.movesSent === before + 2,
      `40 ms で離すと半マス以内で止まる（遅れ ${delay} ms）`);
    await verifyStop(page, other, end);
    x = end.x;
    if (delay) check(await page.evaluate("window.delayedMoves === 2"), "歩き始めと停止の返事を遅らせた");
  }
  await page.evaluate("window.moveDelay = 0");
  const beforeTurn = page.movesSent;
  await key("keyDown", "ArrowRight");
  const right = await page.next("moved");
  check(right !== undefined, "もう一度右に歩く");
  await sleep((21 - x) * 250);
  await key("keyDown", "ArrowUp");
  const turn = await page.next("moved");
  check(turn !== undefined, "右上へ曲がった");
  const { path } = turn.motion;
  const i = path.findIndex((p, k) => p.y < (path[k - 1]?.y ?? p.y));
  const a = path[i - 1]!, b = path[i]!;
  check(b.x - a.x === a.y - b.y && b.x - a.x > 1, "右上へ直線を歩く");
  const speed = (m: typeof turn.motion, t: number) => 10 * distance(positionAt(m, t), positionAt(m, t + 100));
  const t = turn.motion.startedAt + distance(path[0], a) * 250;
  check(Math.abs(speed(turn.motion, t) - speed(right.motion, right.motion.startedAt)) < 0.001, "斜めと横の速さが同じ");
  check(path.some((p, k) => p.x === 23.1875 && path[k + 1]?.x === p.x && path[k + 1]!.y < p.y),
    "壁に当たると上に滑る");
  check(await other.next("moved", 2000, m => isDeepStrictEqual(m, turn)) !== undefined, "別の画面も同じ道、時刻、速さを受け取る");
  await sleep(1100);
  await key("keyUp", "ArrowRight");
  const straight = await page.next("moved");
  check(straight !== undefined && straight.motion.path.at(-1)?.x === 23.1875, "右を離すと上に進む");
  await sleep(180);
  await key("keyUp", "ArrowUp");
  const stop = (await page.next("moved"))?.motion.path.at(-1);
  check(stop !== undefined && stop.x === 23.1875 && page.movesSent === beforeTurn + 4, "押す、曲がる、離すたびに1通");
  await verifyStop(page, other, stop);
  await page.loading(() => page.send("Page.reload"));
  const saved = (await page.next("snapshot"))?.members.find(m => m.memberId === you);
  check(isDeepStrictEqual(saved?.motion.path, [stop]), "読み込み直しても小数の停止位置にいる");
  await verifyStop(page, other, stop);
  const afterTurn = page.movesSent;
  for (const selector of ["#menu-button", "#online", "#minimap", "#stamp-button"]) {
    await page.click(selector);
    await key("keyDown", "ArrowRight");
    await key("keyUp", "ArrowRight");
    await sleep(100);
    check(page.movesSent === afterTurn, `${selector} を開いている間は歩かない`);
    await page.click(selector === "#minimap" ? "#map-close" : selector);
  }
  await page.click("#say");
  const before = page.movesSent;
  await key("keyDown", "ArrowRight");
  await key("keyUp", "ArrowRight");
  await page.send("Input.insertText", { text: "wasd" });
  await sleep(200);
  check(await page.evaluate<boolean>('document.querySelector("#say").value === "wasd"') && page.movesSent === before, "ひとことの入力中は歩かない");
}

await withChrome("keys", async port => {
  const page = await enter(port, you);
  await withChrome("watch", async second => walk(page, await enter(second, freshMemberId())));
});
