import { TOWN, mapOf, walkEndsAt } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { advance, arrive, botCount } from "./bots";

test("設定がなければ出さず、出すのは 3 人まで", () => {
  expect([undefined, "0", "-1", "1.2", "1", "3", "4"].map(botCount)).toEqual([0, 0, 0, 0, 1, 3, 3]);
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
