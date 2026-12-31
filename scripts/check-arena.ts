import { findPath } from "../client/src/path.ts";
import { arenaLevel } from "../shared/src/arena.ts";
import { walkEndsAt } from "../shared/src/motion.ts";
import { mapOf } from "../shared/src/town-map.ts";
import { Page, is3D, selectTown, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR, TOWN } from "./town.ts";

// 円形闘技場に町から歩いて入り、客席のいちばん上と舞台に立ち、舞台のそばの人と話して、外に出る。
const townPage = selectTown();
const url = process.env.ARENA_URL ?? "http://localhost:5173";
const ws = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
const shots = process.env.ARENA_SHOTS;
const town = freshTown(), me = freshMemberId(), other = freshMemberId();
const door = OUTDOOR.doors.find((d) => d.to.map === "arena")!, front = { x: door.tile.x, y: door.tile.y + 1 };
const arena = mapOf(TOWN, door.to.map), exit = arena.doors[0]!;
const TOP = { x: 2, y: 10 }, STAGE = { x: 10, y: 5 }, SAND = { x: 9, y: 8 };
type Tile = typeof TOP;

// 画面を開く前に、門の前（inside なら舞台の前）まで歩いておく。
async function ahead(name: string, id: string, inside: boolean): Promise<Peer> {
  const peer = await Peer.connect(ws, name, id, { town });
  let map = OUTDOOR, at = (await peer.next("snapshot")).members.find((m) => m.memberId === id)!.motion.path[0]!;
  const walk = async (to: Tile) => {
    const path = findPath(map, at, to);
    check(path !== null, `${name}の道がある`);
    peer.send({ t: "move", map: map.id, path });
    const { motion } = await peer.next("moved", (m) => m.memberId === id);
    await sleep(walkEndsAt(motion) - peer.serverNow() + 200);
    at = to;
  };
  await walk(inside ? door.tile : front);
  if (inside) {
    map = arena;
    at = door.to.tile;
    await walk(SAND);
  }
  return peer;
}

async function screen(port: number, friend: Peer): Promise<void> {
  const page = await Page.open(port);
  const shot = async (name: string) => { if (shots) await page.screenshot(`${shots}/arena-${name}.png`); };
  const session = signedSession({ memberId: me, login: "octocat", name: "旅人" });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const)
    await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
  await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
  await page.townReady();
  check(await page.atTile(me, front), "門の前に立つ");
  await shot("outside");

  const step = async (to: Tile, what: string) => {
    await page.tap(await page.evaluate<Tile>(`window.tileOnScreen(${JSON.stringify(to)})`));
    const moved = await page.next("moved", 3000, (m) => m.memberId === me);
    const end = moved?.motion.path.at(-1);
    check(end?.x === to.x && end.y === to.y, `${what}を押すと、そのマスへ歩く`, end);
  };
  if (is3D) check(await page.waitFor('window.town3d.roomReady("arena")', 30_000), "門の前に立っている間に、中を組み立てておく");
  await step(door.tile, "門");
  check(await page.waitFor('window.whereAmI()?.map === "arena"', 10000), "門をくぐって闘技場に入る");
  await page.townReady();
  check(await page.atTile(me, door.to.tile), "門の内側に着く");
  if (is3D) {
    const waited = await page.evaluate<number>("window.town3d.room().waited");
    check(waited < 10, `入ったその場で中が出る（待った時間 ${Math.round(waited)} ms）`);
  }
  check((await page.evaluate<{ area: string }>("window.whereAmI()")).area === "円形闘技場", "区画の名前が円形闘技場になる");
  check((await page.avatars()).some((a) => a.memberId === other), "先に入っていた人が見える");
  await shot("gate");

  // 遠いマスは画面の外なので、見えるところを順に押す。
  const route = async (stops: readonly Tile[], what: string) => {
    for (const stop of stops) {
      await step(stop, `${what}への途中 (${stop.x}, ${stop.y}) `);
      check(await page.atTile(me, stop, 12000), `(${stop.x}, ${stop.y}) に着く（高さ ${arenaLevel(stop.x, stop.y)}）`);
    }
  };
  // 3D の町では、今いる所で 1 周回し、どの向きでも自分の体の半分以上が見えることと、描く量を確かめる。
  const around = async (what: string) => {
    if (!(await page.evaluate<boolean>("window.town3d !== undefined"))) return;
    const seen: number[] = [], calls: number[] = [], triangles: number[] = [];
    for (let k = 0; k < 8; k++) {
      await page.click("#turn-right");
      await sleep(900);
      seen.push(await page.evaluate<number>("window.town3d.room().seen"));
      const drawn = await page.evaluate<{ calls: number; triangles: number }>("(({ calls, triangles }) => ({ calls, triangles }))(window.town3d.info())");
      calls.push(drawn.calls);
      triangles.push(drawn.triangles);
      if (k % 2 === 1 && k < 7) await shot(`${what}-${(k + 1) * 45}`);
    }
    check(seen.every((n) => n >= 0.5), `${what}: 8 方向のどこから見ても、自分が隠れない`, seen);
    check(Math.max(...calls) < 100 && Math.max(...triangles) < 550_000, `${what}: 描く量は、多い向きで ${Math.max(...calls)} 回、三角形 ${Math.max(...triangles)} 個`, { calls, triangles });
  };
  await route([{ x: 10, y: 15 }, { x: 8, y: 11 }, { x: 5, y: 10 }, TOP], "客席のいちばん上");
  await shot("seat");
  await around("客席");
  await route([{ x: 6, y: 9 }, { x: 10, y: 7 }, STAGE], "舞台");
  friend.send({ t: "say", text: "よく見えるよ" });
  check(await page.avatarUntil(other, (a) => a.bubble?.text === "よく見えるよ") !== undefined, "舞台から、砂の床の人のひとことが見える");
  await shot("stage");
  await around("舞台");
  await route([{ x: 10, y: 9 }, { x: 10, y: 14 }, door.to.tile], "門");
  await step(exit.tile, "外への扉");
  check(await page.waitFor(`window.whereAmI()?.map === "${OUTDOOR.id}"`, 10000), "町に出る");
  await page.townReady();
  check(await page.atTile(me, front), "門の前に戻る");
}

const friend = (await ahead("案内人", other, true)).stay();
await (await ahead("旅人", me, false)).close();
try {
  await withTownChrome("check-arena", (port) => screen(port, friend));
} finally {
  await friend.close();
}
