import { type MemberId, OUTDOOR, type Path, type Placed, type Point, TOWN, type Tile, positionAt, receivedWalk, standingAt } from "@nutmeg/shared";
import { expect, test, vi } from "vitest";
import { TownConnection } from "./connection";
import { Town3D } from "./town3d";

const YOU = "1" as MemberId;
type Wire = { members: Map<MemberId, { memberId: MemberId } & Placed>; move: TownConnection["move"]; receive(message: object): void };

// 端末と本物のサーバーの決まりを、時計を手で進めてつなぐ。late は、端末が送ってからサーバーに届くまでのミリ秒を、送った順に並べたもの。
function line(late: number[], from: Point = { x: 18, y: 37 }) {
  vi.stubGlobal("WebSocket", { OPEN: 1 });
  let now = 1_000_000, server: Placed = { map: OUTDOOR.id, motion: standingAt(from, now) }, last: number | undefined;
  const mail: { at: number; run: () => void }[] = [], sent: Path[] = [];
  const town = Object.assign(Object.create(TownConnection.prototype), {
    you: YOU, members: new Map([[YOU, { memberId: YOU, ...server }]]), pendingMoves: 0, refusals: 0, layout: TOWN, serverNow: () => now,
    socket: { readyState: 1, send: (text: string) => {
      const message = JSON.parse(text) as { map: string; path: Path; decidedAt: number };
      sent.push(message.path);
      mail.push({ at: now + (late.shift() ?? 50), run: () => {
        const { at, walked } = receivedWalk(TOWN, server, message, now, last);
        if (walked.ok) { server = walked.placed; last = at; }
        const reply = { t: "moved", memberId: YOU, ...server, decidedAt: message.decidedAt };
        mail.push({ at: now + 50, run: () => town.receive(reply) });
      } });
    } },
  }) as Wire;
  const me = () => town.members.get(YOU)!;
  const screen = Object.assign(Object.create(Town3D.prototype), { town, display: { sailing: false } }) as {
    continueAt?: { step: Tile; time: number }; walkByKey(step?: Tile): void;
  };
  const wait = (ms: number) => {
    for (const end = now + ms; now < end; now++) {
      for (const letter of mail.filter(({ at }) => at <= now)) {
        mail.splice(mail.indexOf(letter), 1);
        letter.run();
      }
      const { continueAt } = screen;
      if (continueAt && now >= continueAt.time) screen.walkByKey(continueAt.step);
    }
  };
  return { press: (step?: Tile) => { screen.walkByKey(step); }, wait, sent, at: () => ({ here: positionAt(me().motion, now), server: positionAt(server.motion, now) }) };
}

test.each([[[50, 50], 800], [[700, 400], 300], [[700, 700, 50], 800]] as const)("知らせが %j ミリ秒遅れても、%i ミリ秒で離したら止まる", (late, held) => {
  const { press, wait, at } = line([...late]);
  press({ x: 1, y: 0 });
  wait(held);
  press();
  wait(3000);
  const stopped = at();
  wait(2000);
  expect(at()).toEqual(stopped);
  expect(stopped.here).toEqual(stopped.server);
  expect(stopped.here.x).toBeLessThan(31);
});

// 曲がった先の壁ですぐ歩き終えていると、離しても、止まる知らせは送らない。
test("歩き終えて離したあとに、前の道が断られても、また歩き出さない", () => {
  const { press, wait, at } = line([700, 400], { x: 20.875, y: 37 });
  press({ x: -1, y: 0 });
  wait(350);
  press({ x: 0, y: -1 });
  wait(310);
  press();
  wait(3000);
  const stopped = at();
  wait(3000);
  expect(at()).toEqual(stopped);
  expect(stopped.here).toEqual(stopped.server);
  expect(stopped.here.y).toBeGreaterThan(35);
});

test("断られ続けても、送り直すのは 3 回まで", () => {
  const { press, wait, sent } = line([700, ...Array<number>(50).fill(900)]);
  press({ x: 1, y: 0 });
  wait(800);
  press();
  wait(20_000);
  expect(sent.length).toBe(5);
});
