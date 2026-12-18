import { TOWN, mapOf, walkEndsAt } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { advance, arrive, botCount } from "./bots";

test("設定がなければ出さず、出すのは 3 人まで", () => {
  expect([undefined, "0", "-1", "1.2", "1", "3", "4"].map(botCount)).toEqual([0, 0, 0, 0, 1, 3, 3]);
});

test("町が眠っても、次の散歩と話す時刻までは何もしない", () => {
  const random = () => 0;
  const [first] = arrive(1, 100, random);
  if (!first) throw new Error();
  expect(advance(first, 1099, random).messages).toEqual([]);
  const { bot, messages } = advance(first, 1100, random);
  expect(messages.map(m => m.t)).toEqual(["moved"]);
  expect(bot.moveAt).toBe(walkEndsAt(bot.presence.motion) + 1000);
  expect(advance(structuredClone(bot), bot.moveAt - 1, random).messages).toEqual([]);
  expect(advance(bot, bot.talkAt, random).messages.at(-1)?.t).toBe("said");
  expect(advance(bot, bot.talkAt, () => 0.9).messages.at(-1)?.t).toBe("stamped");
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
