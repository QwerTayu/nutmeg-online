import { readFileSync } from "node:fs";
import type { Motion, Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { tileAhead } from "../shared/src/motion.ts";
import { STAMP_IDS } from "../shared/src/talk.ts";
import { parseTownMap } from "../shared/src/town-map.ts";
import { freshMemberId } from "./dev-session.ts";
import { Peer, sleep } from "./peer.ts";

// 手元で、仮のメンバーを町に歩き回らせ、ときどき話させる。端末が 1 台でも、ほかの人が歩く様子と、吹き出しやスタンプを画面で見られる。
// 止めるまで続ける（Ctrl+C）。BOTS で人数、BASE_URL でつなぐ先を変えられる。
const BASE_URL = process.env.BASE_URL ?? "ws://localhost:8787";
const BOTS = Number(process.env.BOTS ?? 2);
const TOWN = parseTownMap(JSON.parse(readFileSync(new URL("../assets/maps/town.json", import.meta.url), "utf8")));
// ボットが話す短い文。
const LINES = [
  "こんにちは",
  "おつかれさまです",
  "いい天気ですね",
  "PR 出しました",
  "レビューお願いします",
  "ちょっと休憩",
  "今日は何する？",
  "広場に集まろう",
];

function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(Math.random() * items.length)];
  if (item === undefined) throw new Error("選ぶものがない");
  return item;
}

function endOf(motion: Motion): number {
  return motion.startedAt + ((motion.path.length - 1) / motion.speed) * 1000;
}

function randomPath(from: Tile) {
  for (;;) {
    const to = { x: Math.floor(Math.random() * TOWN.width), y: Math.floor(Math.random() * TOWN.height) };
    const path = findPath(TOWN, from, to);
    if (path !== null && path.length >= 4 && path.length <= 30) return path;
  }
}

// 歩き、3 回に 1 回は歩いている途中で向きを変え、それ以外は止まってから 1〜3 秒休む。
async function wander(peer: Peer, id: string, label: string): Promise<void> {
  for (;;) {
    const current = peer.motionOf(id);
    if (current === undefined) throw new Error(`${label} が町から消えた`);
    peer.send({ t: "move", path: randomPath(tileAhead(current, peer.serverNow())) });
    const moved = await peer.next("moved", (message) => message.memberId === id);
    const left = endOf(moved.motion) - peer.serverNow();
    if (Math.random() < 1 / 3) await sleep(left * (0.3 + 0.4 * Math.random()));
    else await sleep(left + 1000 + Math.random() * 2000);
  }
}

// 10〜20 秒ごとに、半分は短い文の吹き出しを、半分はスタンプを送る。連投の上限（10 秒に 5 回）には当たらない。
async function chatter(peer: Peer): Promise<void> {
  for (;;) {
    await sleep(10_000 + Math.random() * 10_000);
    peer.send(Math.random() < 0.5 ? { t: "say", text: pick(LINES) } : { t: "stamp", id: pick(STAMP_IDS) });
  }
}

async function main(): Promise<void> {
  const bots = await Promise.all(
    Array.from({ length: BOTS }, async (_, i) => {
      const id = freshMemberId();
      const label = `ボット ${i + 1}`;
      const peer = await Peer.connect(BASE_URL, label, id);
      await peer.next("snapshot");
      return { peer, id, label };
    }),
  );
  console.log(`${bots.length} 人のボットが歩き、ときどき話している。Ctrl+C で止める`);
  // 画面と同じく 20 秒ごとに ping を送る。送らないと、サーバーに黙って死んだ接続として閉じられる。
  setInterval(() => bots.forEach(({ peer }) => void peer.ping()), 20_000);
  await Promise.all(bots.flatMap(({ peer, id, label }) => [wander(peer, id, label), chatter(peer)]));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
