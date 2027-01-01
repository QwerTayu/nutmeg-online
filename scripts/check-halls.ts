import { findPath } from "../client/src/path.ts";
import { mkdirSync } from "node:fs";
import type { Tile } from "@nutmeg/shared";
import { walkEndsAt } from "../shared/src/motion.ts";
import { mapOf } from "../shared/src/town-map.ts";
import { Page, is3D, selectTown, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR, TOWN } from "./town.ts";

const townPage = selectTown();
const url = process.env.HALLS_URL ?? "http://localhost:5173";
const ws = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
const shots = process.env.HALLS_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

for (const [hall, side, x, y, insideX, insideY] of [
  ["library", "south", 38, 21, 8, 10],
  ["library", "east", 40, 18, 15, 6],
  ["market", "left", 25, 42, 4, 8],
  ["market", "center", 28, 42, 8, 8],
  ["market", "right", 31, 42, 11, 8],
] as const) {
  const label = hall === "library" ? "図書館" : "市場・商館";
  const back = { x: 8, y: hall === "library" ? 2 : 1 };
  const town = freshTown(), me = freshMemberId(), other = freshMemberId();
  const door = OUTDOOR.doors.find(d => d.to.map === hall && d.tile.x === x && d.tile.y === y)!;
  const front = side === "east" ? { x: x + 1, y } : { x, y: y + 1 };
  const room = mapOf(TOWN, door.to.map), exit = room.doors.find(d => d.tile.x === insideX && d.tile.y === insideY)!;
  // 初めて町に来た二人を、画面を開く前に扉の前と室内へ歩かせる。
  async function ahead(name: string, id: string, inside: boolean): Promise<Peer> {
    const peer = await Peer.connect(ws, name, id, { town });
    const snapshot = await peer.next("snapshot");
    check(snapshot.byShip, `${name}が船で着く`);
    let map = OUTDOOR, at = snapshot.members.find((m) => m.memberId === id)!.motion.path[0]!;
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
      map = room;
      at = door.to.tile;
      await walk({ x: side === "left" ? 8 : 6, y: 4 });
    }
    return peer;
  }

  async function screen(port: number, friend: Peer): Promise<void> {
    const page = await Page.open(port);
    const photo = (name: string) => `${shots}/${hall}-${side}-${is3D ? "3d" : "2d"}-${name}.png`;
    const session = signedSession({ memberId: me, login: "octocat", name: "旅人" });
    for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const)
      await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
    await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
    await page.townReady();
    check(await page.atTile(me, front), "門の前に立つ");
    if (shots && (hall === "library" || side === "center")) {
      await page.resize({ width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await page.townReady();
      if (is3D && side === "east") {
        for (let i = 0; i < 2; i++) {
          await page.click("#turn-right");
          await sleep(900);
        }
      }
      await page.screenshot(photo("outside"), 1440, 900);
    }
    await page.resize({ width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await page.townReady();

    const step = async (to: Tile, what: string) => {
      await page.tap(await page.evaluate<Tile>(`window.tileOnScreen(${JSON.stringify(to)})`));
      const moved = await page.next("moved", 3000, (m) => m.memberId === me);
      const end = moved?.motion.path.at(-1);
      check(end?.x === to.x && end.y === to.y, `${what}を押すと、そのマスへ歩く`, end);
    };
    await step(door.tile, "門");
    check(await page.waitFor(`window.whereAmI()?.map === "${hall}"`, 10000), "扉から中に入る");
    await page.townReady();
    check(await page.atTile(me, door.to.tile), "門の内側に着く");
    check((await page.evaluate<{ area: string }>("window.whereAmI()")).area === label, `${label}の名前が出る`);
    check((await page.avatars()).some((a) => a.memberId === other), "先に入っていた人が見える");
    if (shots) await page.screenshot(photo("inside"));

    const walkTo = async (tile: Tile) => {
      await step(tile, "床");
      check(await page.atTile(me, tile, 12000), `(${tile.x}, ${tile.y}) に着く`);
    };
    const middle = { x: side === "left" ? 6 : 8, y: 4 };
    if (side === "east") await walkTo({ x: 11, y: 6 });
    await walkTo(middle);
    await walkTo(back);
    if (shots) await page.screenshot(photo("back"));
    if (is3D) {
      const seen: number[] = [];
      for (let k = 0; k < 8; k++) {
        await page.click("#turn-right");
        await sleep(900);
        seen.push(await page.evaluate<number>("window.town3d.room().seen"));
      }
      check(seen.every(n => n >= 0.5), `${label}の奥で8方向から自分が見える`, seen);
    }
    const text = `${label}に着いたよ`;
    await page.click("#say");
    await page.send("Input.insertText", { text });
    await page.pressEnter();
    const said = await friend.next("said", m => m.memberId === me);
    check(said.text === text, "中で話したひとことがもう一人に届く");
    await walkTo(middle);
    if (side === "east") await walkTo({ x: 11, y: 6 });
    await walkTo(door.to.tile);
    await step(exit.tile, "外への扉");
    check(await page.waitFor(`window.whereAmI()?.map === "${OUTDOOR.id}"`, 10000), "町に出る");
    await page.townReady();
    check(await page.atTile(me, front), "扉の前に戻る");
  }

  const friend = (await ahead("案内人", other, true)).stay();
  try {
    await (await ahead("旅人", me, false)).close();
    await withTownChrome("check-halls", (port) => screen(port, friend));
  } finally {
    await friend.close();
  }
}
