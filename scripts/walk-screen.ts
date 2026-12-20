import { Page } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";
import type { TOWN } from "./town.ts";

const town = freshTown();
const url = process.env.HARBOR_URL ?? "http://localhost:5173";
export const you = freshMemberId();

export async function enter(port: number, memberId: typeof you) {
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

export async function verifyStop(page: Page, other: Page, tile: typeof TOWN.spawn.tile) {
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
