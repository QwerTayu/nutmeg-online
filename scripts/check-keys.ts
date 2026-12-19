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
  await page.loading(() => page.send("Page.navigate", { url }));
  check((await page.next("snapshot")) !== undefined && await page.waitFor("window.avatarsOnScreen?.().length && !window.arrivalOnScreen()", 10000), "船から降りた");
  return page;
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
  await key("keyDown", "ArrowRight");
  check((await page.next("moved")) !== undefined, "もう一度右に歩く");
  await sleep(100);
  await key("keyDown", "KeyS");
  const turn = await page.next("moved");
  check(turn?.motion.path.at(-1)?.y === tile.y + 1 && Number(page.movesSent) === 4, "S で下に曲がり、曲がるときは 1 通");
  await key("keyUp", "ArrowRight");
  await sleep(700);
  await key("keyDown", "KeyS", true);
  await key("keyUp", "KeyS");
  await sleep(200);
  check(Number(page.movesSent) === 4, "壁まで進んだら長押しでも離しても送らない");
  for (const selector of ["#menu-button", "#online", "#minimap", "#stamp-button"]) {
    await page.click(selector);
    await key("keyDown", "ArrowRight");
    await key("keyUp", "ArrowRight");
    await sleep(100);
    check(Number(page.movesSent) === 4, `${selector} を開いている間は歩かない`);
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
