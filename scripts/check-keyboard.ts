import { writeFileSync } from "node:fs";
import { Page, selectTown, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { check, sleep } from "./peer.ts";

// iPhone のように、キーボードが画面の大きさを変えずに画面全体を上へずらすとき、自分と欄が見えている範囲に収まることを確かめる。
// Chrome は画面のキーボードを出せないので、visualViewport を、iPhone と同じ値を返す物に差し替える。
const townPage = selectTown();
const url = process.env.KEYBOARD_URL ?? "http://localhost:5173";
const shots = process.env.KEYBOARD_SHOTS;
const you = freshMemberId();
// 画面の高さ 844 のうち、下の 364 がキーボード。iPhone は、打つ欄が見えるまで 364 ずらす。
const FULL = 844, SHOWN = { top: 364, height: 480 };

const FAKE = `(() => {
  const view = Object.assign(new EventTarget(), { height: ${FULL}, width: 390, pageTop: 0, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { value: view, configurable: true });
  window.keyboard = open => {
    Object.assign(view, open ? { height: ${SHOWN.height}, pageTop: ${SHOWN.top}, offsetTop: ${SHOWN.top} } : { height: ${FULL}, pageTop: 0, offsetTop: 0 });
    view.dispatchEvent(new Event("resize"));
  };
})()`;
type Box = { top: number; bottom: number; height: number };

await withTownChrome("check-keyboard", async (port) => {
  const page = await Page.open(port);
  const box = (selector: string) => page.evaluate<Box>(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
  const me = async () => (await page.avatars()).find((a) => a.memberId === you)!.body.y;
  const inside = ({ top, bottom }: { top: number; bottom: number }) => top >= SHOWN.top && bottom <= SHOWN.top + SHOWN.height;
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
  const session = signedSession({ memberId: you, login: "octocat", name: "旅人" });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, freshTown()]] as const)
    await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
  await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
  await page.townReady();
  const before = { me: await me(), talk: await box("#talk"), game: await box("#game canvas") };

  await page.click("#say");
  await page.evaluate("window.keyboard(true)");
  await sleep(1000);
  if (shots) {
    const { data } = (await page.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: SHOWN.top, width: 390, height: SHOWN.height, scale: 1 } })) as { data: string };
    writeFileSync(`${shots}/keyboard.png`, Buffer.from(data, "base64"));
  }
  const [online, talk, game, y] = [await box("#online"), await box("#talk"), await box("#game canvas"), await me()];
  check(inside(online), "キーボードが出ても、上の欄が見えている", online);
  check(y > online.bottom && y < talk.top, "自分が、上の欄と打つ欄の間に見えている", { y, online, talk });
  check(inside(talk) && talk.bottom === SHOWN.top + SHOWN.height, "打つ欄は、キーボードのすぐ上に付く", talk);
  check(game.top === SHOWN.top && game.height === SHOWN.height, "町は、見えている範囲だけに描く", game);
  check(await page.evaluate<boolean>('document.activeElement.id === "say"'), "打つ欄のフォーカスは残る");

  await page.click("#stamp-button");
  check(await page.evaluate<boolean>('document.activeElement.id !== "say"'), "スタンプを開くと、先にキーボードを閉じる");
  await page.evaluate("window.keyboard(false)");
  check(await page.evaluate<boolean>('!document.querySelector("#palette").hidden'), "スタンプのパレットは開いている");
  await page.click("#stamp-button");
  await sleep(1000);
  const after = { me: await me(), talk: await box("#talk"), game: await box("#game canvas") };
  check(Math.abs(after.me - before.me) < 1 && after.talk.top === before.talk.top && after.game.height === before.game.height, "キーボードを閉じると、元の大きさに戻る", { before, after });
});
