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
    x++;
    check(end?.x === x && end.y === tile.y && page.movesSent === before + 2, `40 ms で離すと 1 マスで止まる（遅れ ${delay} ms）`);
    await verifyStop(page, other, end);
    if (delay) check(await page.evaluate("window.delayedMoves === 2"), "歩き始めと停止の返事を遅らせた");
  }
  await page.evaluate("window.moveDelay = 0");
  const beforeTurn = page.movesSent;
  await key("keyDown", "ArrowRight");
  check((await page.next("moved")) !== undefined, "もう一度右に歩く");
  await sleep((TOWN.spawn.tile.x + 8 - x) * 250 - 120);
  await key("keyDown", "ArrowUp");
  const turn = await page.next("moved");
  const path = turn?.motion.path ?? [];
  const i = path.findIndex(p => p.y === tile.y - 1);
  const first = path[i];
  check(first !== undefined && path[i + 1]?.x === first.x + 1 && path[i + 1]?.y === first.y &&
    path[i + 2]?.x === first.x + 1 && path[i + 2]?.y === first.y - 1 && page.movesSent === beforeTurn + 2,
    "右と上で階段を進み、押すたびに 1 通送る");
  check(path.map(p => `${p.x},${p.y}`).join(" ").includes("23,32 23,31 23,30 23,29 24,29 24,28 25,28"),
    "壁に沿って上へ進み、壁が途切れたら右と上の階段に戻る");
  await sleep(950);
  await key("keyUp", "ArrowRight");
  const straight = await page.next("moved");
  check(straight !== undefined && straight.motion.path.slice(1).every(p => p.x === straight.motion.path[1]?.x), "右を離すと上だけに進む");
  const afterTurn = page.movesSent;
  await sleep(straight.motion.path.length * 250);
  await key("keyDown", "ArrowUp", true);
  await key("keyUp", "ArrowUp");
  await sleep(200);
  check(page.movesSent === afterTurn, "壁まで進んだら長押しでも離しても送らない");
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
