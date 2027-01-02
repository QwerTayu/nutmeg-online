import { selectTown, Page } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";
import { TOWN } from "./town.ts";

const townPage = selectTown();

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
  await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
  await page.townReady();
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
    check(await screen.atTile(you, tile), "画面の丸が停止先にいる");
  }
}

export async function delayedWalk(page: Page, other: Page, start: () => Promise<unknown>, stop: () => Promise<unknown>) {
  let tile = TOWN.spawn.tile;
  // 込んだ機械では、歩き出しの知らせが 500 ms より遅れて届き、止まる知らせが断られることがある。
  // 端末がやり直して止まるのを見届けてから、その回は測り直す。
  const delays = [150, 300];
  for (let refused = 0; delays.length > 0;) {
    const delay = delays[0]!;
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
    const far = (await page.next("moved"))?.motion.path.at(-1);
    let end = (await page.next("moved"))?.motion.path.at(-1), again = 0;
    for (; end !== undefined && end.x === far?.x && again < 3; again++) end = (await page.next("moved"))?.motion.path.at(-1);
    check(end !== undefined && end.x > tile.x && end.x !== far?.x && page.movesSent === before + 2 + again, `${delay} ms でも開始と停止の 2 通（断られた分は 1 通ずつ増える）`, { again, end });
    tile = end;
    await verifyStop(page, other, end);
    const frames = await page.evaluate<{t:number; x:number}[]>(
      "cancelAnimationFrame(window.walkFrame); window.sendDelay = window.moveDelay = 0; window.framesWalked");
    if (again > 0) {
      check(++refused <= 4, "断られたが、離した所の近くで止まった。測り直す");
      continue;
    }
    delays.shift();
    const first = frames.findIndex(f => f.x > frames[0]!.x + 1e-6);
    const back = Math.max(...frames.slice(release).map(f => f.x - end.x));
    check(back < 1e-6 && frames.slice(release + 1).every((f,i) => f.x >= frames[release+i]!.x - 1e-6),
      `${delay} ms で離したあとに戻らない`, { back });
    check(first > 0 && first <= release && frames[first]!.x - frames[0]!.x <=
      (frames[first]!.t - frames[first - 1]!.t) * 4 / 1000 + 1e-6, `${delay} ms で最初の一コマが跳ばない`, frames.slice(0, first + 1));
  }
  return tile;
}
