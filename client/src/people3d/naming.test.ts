import type { MemberId } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { type Badge, LEVEL, type Naming, TAP_SHOWN_MS, badgeAt, levelOf } from "./naming";

const you = "1" as MemberId, friend = "2" as MemberId, other = "3" as MemberId;

describe("名前を出すか", () => {
  const nobody: Naming = { you, hovered: null, tapped: undefined, said: new Map() };

  test("自分の名前はいつも出し、ほかの人は、ふだんはアイコンだけ", () => {
    expect(levelOf(you, nobody, 0)).toBe(LEVEL.named);
    expect(levelOf(friend, nobody, 0)).toBe(LEVEL.icon);
    // 町に入る前は、自分がだれか分からない。
    expect(levelOf(you, { ...nobody, you: null }, 0)).toBe(LEVEL.icon);
  });

  test("マウスを重ねている人の名前だけを、いちばん手前に出す", () => {
    const naming = { ...nobody, hovered: friend };
    expect([you, friend, other].map((id) => levelOf(id, naming, 0))).toEqual([LEVEL.named, LEVEL.asked, LEVEL.icon]);
  });

  test("タップした人の名前は、4 秒たつと戻る。別の人をタップすると、すぐに替わる", () => {
    const naming = { ...nobody, tapped: { memberId: friend, at: 1000 } };
    expect(TAP_SHOWN_MS).toBe(4000);
    expect(levelOf(friend, naming, 1000)).toBe(LEVEL.asked);
    expect(levelOf(friend, naming, 4999)).toBe(LEVEL.asked);
    expect(levelOf(friend, naming, 5000)).toBe(LEVEL.icon);
    expect(levelOf(other, naming, 1000)).toBe(LEVEL.icon);
    expect(levelOf(friend, { ...naming, tapped: { memberId: other, at: 2000 } }, 2000)).toBe(LEVEL.icon);
  });

  test("話した人の名前は、吹き出しと同じ 10 秒で戻る", () => {
    const naming = { ...nobody, said: new Map([[friend, { at: 1000 }]]) };
    expect(levelOf(friend, naming, 10_999)).toBe(LEVEL.named);
    expect(levelOf(friend, naming, 11_000)).toBe(LEVEL.icon);
    expect(levelOf(friend, { ...naming, hovered: friend }, 1000)).toBe(LEVEL.asked);
  });
});

describe("押したアイコンの人", () => {
  const icon = (memberId: MemberId, x: number, y: number, order: number): Badge => ({ memberId, x, y, width: 20, radius: 10, order });

  test("丸の外は押したと見ない", () => {
    const badges = [icon(friend, 100, 100, 1)];
    expect(badgeAt(badges, 109, 100)).toBe(friend);
    expect(badgeAt(badges, 111, 100)).toBeNull();
    // 丸を囲む四角の角。
    expect(badgeAt(badges, 108, 108)).toBeNull();
  });

  test("重なっていれば、手前の人を選ぶ。手前の丸から外れたところでは、後ろの人を選べる", () => {
    const badges = [icon(friend, 100, 100, 5), icon(other, 108, 100, 9), icon(you, 104, 100, 2)];
    expect(badgeAt(badges, 104, 100)).toBe(other);
    expect(badgeAt([...badges].reverse(), 104, 100)).toBe(other);
    expect(badgeAt(badges, 93, 100)).toBe(friend);
  });

  test("横に長い札は、名前の上も端の丸みの内側も、その人を選ぶ", () => {
    const plate: Badge = { memberId: you, x: 100, y: 100, width: 104, radius: 16, order: 9 };
    expect(badgeAt([plate], 60, 100)).toBe(you);
    expect(badgeAt([plate], 100, 115)).toBe(you);
    expect(badgeAt([plate], 50, 114)).toBeNull();
    expect(badgeAt([plate], 153, 100)).toBeNull();
  });
});
