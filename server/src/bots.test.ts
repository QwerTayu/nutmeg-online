import { TOWN, workshopAt, withBuildings, mapOf, standingAt, walkEndsAt } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { advance, arrive, botTiles, botCount } from "./bots";

test("図書館が建つ前の区画の全マス（扉を含む）からボットを屋外の地面に戻す", () => {
  const map = mapOf(TOWN, TOWN.spawn.map);
  for (let y = 16; y <= 21; y++) for (let x = 35; x <= 40; x++) {
    const tile = botTiles(arrive(1, 0, () => 0, [{ x, y }], TOWN), 0)[0]!;
    expect(map.walkable(tile)).toBe(true);
    expect(map.doors.map(d => d.tile)).not.toContainEqual(tile);
  }
});

test("4 段の鐘楼の扉を避けてボットが歩き始める", () => {
  const bots = arrive(1, 0, () => 0, [{ x: 17, y: 18 }], withBuildings(TOWN, 4, []));
  expect(botTiles(bots, 0)).toEqual([{ x: 17, y: 19 }]);
});

test("保存したマスに工房が建ったら、扉を避けて近くから歩き出す", () => {
  const town = withBuildings(TOWN, 0, [workshopAt({ members: 5, plot: 4, kind: "PJ", name: "例", color: "#123456" }, 0)]);
  const bots = arrive(1, 0, () => 0, [{ x: 46, y: 32 }], town);
  expect(botTiles(bots, 0)).toEqual([{ x: 46, y: 33 }]);
});

test("設定がなければ出さず、出すのは名前の数（4 人）まで", () => {
  expect([undefined, "0", "-1", "1.2", "1", "3", "4", "5"].map(botCount)).toEqual([0, 0, 0, 0, 1, 3, 4, 4]);
});

test("地図が変わって、いるマスが歩けなくなったら、歩けるマスに移ってまた歩く", () => {
  const cliff = { x: 10, y: 11 }, map = mapOf(TOWN, TOWN.spawn.map);
  expect(map.walkable(cliff)).toBe(false);
  const [stuck] = arrive(1, 0, () => 0);
  let bot = { ...stuck!, presence: { ...stuck!.presence, motion: standingAt(cliff, 0) } }, moves = 0;
  for (let now = 15_000; now <= 600_000; now += 15_000) {
    const next = advance(bot, now, () => 0.5);
    moves += next.messages.filter(m => m.t === "moved").length;
    bot = next.bot;
  }
  expect(moves).toBeGreaterThan(1);
  expect(map.walkable(botTiles([bot], 600_000)[0]!)).toBe(true);
});

test("最初の散歩は 15 秒ごとに 1 人ずつ始める", () => {
  const random = () => 0;
  const bots = arrive(3, 100, random);
  for (const [i, bot] of bots.entries()) {
    const start = 100 + (i + 1) * 15_000;
    expect(advance(structuredClone(bot), start - 1, random).messages.some(m => m.t === "moved")).toBe(false);
    expect(advance(bot, start, random).messages[0]?.t).toBe("moved");
  }
});

test("散歩の後は 10〜40 秒、会話は 30〜90 秒待ち、次の刻みで動く", () => {
  let seed = 42;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  let bots = arrive(3, 0, random);
  const lastTalk = new Map<string, number>();
  const kinds = new Set<string>();
  let together = 0;
  let walks = 0;
  for (let now = 15_000; now <= 3_600_000; now += 15_000) {
    let moved = 0;
    bots = bots.map(bot => {
      const result = advance(bot, now, random);
      for (const message of result.messages) {
        kinds.add(message.t);
        if (message.t === "moved") {
          moved++;
          const rest = message.motion.startedAt - walkEndsAt(bot.presence.motion);
          expect(rest).toBeGreaterThanOrEqual(10_000);
          expect(rest).toBeLessThan(55_000);
          expect(message.motion.startedAt % 15_000).toBe(0);
        } else if (message.t === "said" || message.t === "stamped") {
          const interval = message.at - (lastTalk.get(message.memberId) ?? 0);
          expect(interval).toBeGreaterThanOrEqual(30_000);
          expect(interval).toBeLessThanOrEqual(90_000);
          lastTalk.set(message.memberId, message.at);
        }
      }
      return result.bot;
    });
    walks += moved;
    if (moved === 3) together++;
  }
  expect(kinds).toEqual(new Set(["moved", "said", "stamped"]));
  expect(walks).toBeGreaterThanOrEqual(240);
  expect(lastTalk.size).toBe(3);
  for (const at of lastTalk.values()) expect(3_600_000 - at).toBeLessThan(90_000);
  expect(together).toBeLessThan(60);
});

test("何度歩いても屋外にいて、壁も扉も通らない", () => {
  let seed = 1;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const map = mapOf(TOWN, TOWN.spawn.map);
  for (let bot of arrive(3, 0, random)) {
    for (let i = 0; i < 100; i++) {
      const now = bot.moveAt;
      bot = advance(bot, now, random).bot;
      expect(bot.moveAt).toBeGreaterThan(now);
      expect(bot.presence.map).toBe(map.id);
      for (const tile of bot.presence.motion.path) {
        expect(map.walkable(tile)).toBe(true);
        expect(map.doors.some(d => d.tile.x === tile.x && d.tile.y === tile.y)).toBe(false);
      }
    }
  }
});

test("消えたマスに戻り、壁と扉なら別々の地面に出る", () => {
  const map = mapOf(TOWN, TOWN.spawn.map);
  const saved = [TOWN.spawn.tile, { x: 0, y: 0 }, map.doors[0]!.tile];
  expect(map.walkable(saved[1]!)).toBe(false);
  const tiles = botTiles(arrive(3, 0, () => 0, saved), 0);
  expect(tiles[0]).toEqual(saved[0]);
  expect(new Set(tiles.map(t => JSON.stringify(t))).size).toBe(3);
  for (const tile of tiles) {
    expect(map.walkable(tile)).toBe(true);
    expect(map.doors.map(d => d.tile)).not.toContainEqual(tile);
  }
});

test("歩いている途中なら、その時刻にいるマスを残す", () => {
  const bot = arrive(1, 0, () => 0)[0]!;
  const walking = advance(bot, bot.moveAt, () => 0).bot;
  const { startedAt, speed, path } = walking.presence.motion;
  expect(path.length).toBeGreaterThan(2);
  expect(botTiles([walking], startedAt + 1200 / speed)).toEqual([path[1]]);
});

test("苗字と名前を組み合わせた名前で、太郎は yamato、花子は mio で話す", () => {
  const bots = arrive(4, 0, () => 0);
  expect(bots.map(bot => bot.presence.name)).toEqual(["長岡太郎", "長岡花子", "技大太郎", "技大花子"]);
  const voices = bots.map(bot => advance({ ...bot, talkAt: 0 }, 0, () => 0).messages[0]);
  expect(voices).toMatchObject([{ voice: "yamato" }, { voice: "mio" }, { voice: "yamato" }, { voice: "mio" }]);
});
