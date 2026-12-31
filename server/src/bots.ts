import {
  type Presence, type ServerMessage, type Tile, type TownMap, STAMP_IDS, TOWN, botMemberId,
  type Town, tilesIn, positionAt, mapOf, standingAt, tileAhead, tileOf, walk, walkEndsAt,
} from "@nutmeg/shared";

import { outsideBuilding } from "./arrival";

export const BOT_TICK_MS = 15_000;

// 苗字と名前を組み合わせる（長岡太郎・長岡花子・技大太郎・技大花子の順）。声は名前で決める。
const FAMILY = ["長岡", "技大"];
const GIVEN = [{ name: "太郎", voice: "yamato" }, { name: "花子", voice: "mio" }] as const;
const PEOPLE = FAMILY.flatMap(family => GIVEN.map(given => ({ name: family + given.name, voice: given.voice })));
const NAMES = PEOPLE.map(p => p.name);
const LINES = ["船が見えたよ", "潮のにおいがする", "広場に行こう", "いい風だね", "灯台まで散歩しよう"];
type Random = () => number;
export type Bot = { presence: Presence; moveAt: number; talkAt: number };

export function botCount(value?: number | string): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, NAMES.length) : 0;
}

function nextTalk(now: number, random: Random): number {
  return now + (2 + Math.floor(random() * 5)) * BOT_TICK_MS;
}

export function botTiles(bots: Bot[], now: number): Tile[] {
  return bots.map(({ presence }) => {
    const { x, y } = positionAt(presence.motion, now);
    return { x: Math.round(x), y: Math.round(y) };
  });
}

// 立ってよいマスか。扉のマスには立たない。
const standable = (map: TownMap) => (p: Tile): boolean => map.walkable(p) && !map.doors.some(d => same(d.tile, p));
const openTiles = (map: TownMap): Tile[] => tilesIn({ x: 0, y: 0, width: map.width, height: map.height }).filter(standable(map));

export function arrive(count: number, now: number, random: Random, saved: Tile[] = [], town: Town = TOWN): Bot[] {
  const map = mapOf(town, town.spawn.map);
  saved = saved.map(p => outsideBuilding(town, p));
  const valid = standable(map);
  const choices = openTiles(map).filter(p => !saved.some(t => same(t, p)));
  return NAMES.slice(0, count).map((name, i) => {
    const old = saved[i];
    const tile = old && valid(old) ? old : choices.splice(Math.floor(random() * choices.length), 1)[0]!;
    return {
      presence: { bot: true, name, memberId: botMemberId(name), map: map.id, motion: standingAt(tile, now) },
      moveAt: now + (i + 1) * BOT_TICK_MS,
      talkAt: nextTalk(now, random),
    };
  });
}

// 扉を避け、直前のマスに戻らずに歩けるところまで進む。行き止まりでは次の散歩まで休む。
function trail(from: Tile, random: Random, town: Town): [Tile, ...Tile[]] {
  const map = mapOf(town, town.spawn.map);
  const path: [Tile, ...Tile[]] = [from];
  const steps = 6 + Math.floor(random() * 18);
  let here = from;
  for (let i = 0; i < steps; i++) {
    const { x, y } = here;
    const options = [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]
      .filter(p => map.walkable(p) && !map.doors.some(d => same(d.tile, p)) && !path.some(t => same(t, p)));
    const next = options[Math.floor(random() * options.length)];
    if (!next) break;
    path.push(next);
    here = next;
  }
  return path;
}

function same(a: Tile, b: Tile): boolean {
  return a.x === b.x && a.y === b.y;
}

export function advance(bot: Bot, now: number, random: Random, town: Town = TOWN): { bot: Bot; messages: ServerMessage[] } {
  let { presence, moveAt, talkAt } = bot;
  const { memberId, map } = presence;
  const messages: ServerMessage[] = [];
  const here = mapOf(town, map);
  // 建物の扉は歩けても、そこからボットの道は作れない。
  const tile = tileOf(positionAt(presence.motion, now));
  if (!standable(here)(tile)) {
    const outside = map === town.spawn.map ? outsideBuilding(town, tile) : tile;
    const free = same(tile, outside) ? openTiles(here) : [outside];
    const motion = standingAt(free[Math.floor(random() * free.length)]!, now);
    presence = { ...presence, motion };
    messages.push({ t: "moved", memberId, map, motion });
  } else if (now >= moveAt) {
    const path = trail(tileAhead(presence.motion, now), random, town);
    const result = walk(town, presence, map, path, now);
    let end = now;
    if (result.ok && path.length > 1) {
      const { motion } = result.placed;
      presence = { ...presence, motion };
      messages.push({ t: "moved", memberId, map, motion });
      end = walkEndsAt(motion);
    }
    const rest = 10_000 + random() * 30_000;
    moveAt = now + Math.ceil((end - now + rest) / BOT_TICK_MS) * BOT_TICK_MS;
  }

  if (now >= talkAt) {
    if (random() < 0.5) {
      const text = LINES[Math.floor(random() * LINES.length)] ?? "こんにちは";
      messages.push({ t: "said", memberId, text, voice: PEOPLE.find(p => p.name === presence.name)?.voice ?? "mio", at: now });
    } else {
      const stampId = STAMP_IDS[Math.floor(random() * STAMP_IDS.length)] ?? "wave";
      messages.push({ t: "stamped", memberId, stampId, at: now });
    }
    talkAt = nextTalk(now, random);
  }
  return { bot: { presence, moveAt, talkAt }, messages };
}
