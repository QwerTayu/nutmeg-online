import { flatTown, Page } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";
import { TOWN } from "./town.ts";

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
      send(data) {
        if (window.sendDelay && typeof data === "string" && data.includes('"move"')) {
          setTimeout(() => super.send(data), window.sendDelay);
        } else super.send(data);
      }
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
  await page.loading(() => page.send("Page.navigate", { url: flatTown(url) }));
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

export async function delayedWalk(page: Page, other: Page, start: () => Promise<unknown>, stop: () => Promise<unknown>) {
  let tile = TOWN.spawn.tile;
  for (const delay of [150, 300]) {
    const before = page.movesSent;
    await page.evaluate(`(() => {
      window.sendDelay = window.moveDelay = ${delay};
      window.framesWalked = [];
      function frame(t) {
        const body = window.avatarsOnScreen().find(a => a.memberId === "${you}").body;
        const left = window.tileOnScreen({x:12,y:36}).x;
        const scale = window.tileOnScreen({x:13,y:36}).x - left;
        window.framesWalked.push({t: window.drawnAt ?? t, x:12 + (body.x - left) / scale});
        window.walkFrame = requestAnimationFrame(frame);
      }
      frame(performance.now());
    })()`);
    await start();
    await sleep(800);
    const release = await page.evaluate<number>("window.framesWalked.length - 1");
    await stop();
    await page.next("moved");
    const end = (await page.next("moved"))?.motion.path.at(-1);
    check(end !== undefined && end.x > tile.x && page.movesSent === before + 2, `${delay} ms でも開始と停止の 2 通`);
    tile = end;
    await verifyStop(page, other, end);
    const frames = await page.evaluate<{t:number; x:number}[]>(
      "cancelAnimationFrame(window.walkFrame); window.sendDelay = window.moveDelay = 0; window.framesWalked");
    const first = frames.findIndex(f => f.x > frames[0]!.x + 1e-6);
    const back = Math.max(...frames.slice(release).map(f => f.x - end.x));
    check(back < 1e-6 && frames.slice(release + 1).every((f,i) => f.x >= frames[release+i]!.x - 1e-6),
      `${delay} ms で離したあとに戻らない`, { back });
    check(first > 0 && first <= release && frames[first]!.x - frames[0]!.x <=
      (frames[first]!.t - frames[first - 1]!.t) * 4 / 1000 + 1e-6, `${delay} ms で最初の一コマが跳ばない`, frames.slice(0, first + 1));
  }
  return tile;
}
