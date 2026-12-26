import { type MemberId, MOORED_MS, OUTBOUND_MS, OUTDOOR, type Path, type Presence } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { Harbor, arrivalNews } from "./voyage";

const [me, ann, ben] = ["1", "2", "3"] as [MemberId, MemberId, MemberId];
const person = (memberId: MemberId, name: string, path: Path = [{ x: 12, y: 36 }], startedAt = 1000): Presence => ({ memberId, name, map: OUTDOOR.id, motion: { path, startedAt, speed: 4 } });
const members = new Map([[me, person(me, "自分")], [ann, person(ann, "octocat")], [ben, person(ben, "旅人")]]);

describe("着いた知らせ", () => {
  const both = { sailedAt: 1000, riders: [ann, ben] };

  test("船が港に着いたときに 1 回だけ、乗ってきた人の名前を返す", () => {
    const harbor = new Harbor();
    expect(harbor.takeArrived(9000, members, me)).toEqual([]);
    harbor.join(both);
    expect(harbor.takeArrived(1000 + MOORED_MS - 1, members, me)).toEqual([]);
    expect(harbor.takeArrived(1000 + MOORED_MS, members, me)).toEqual(["octocat", "旅人"]);
    expect(harbor.takeArrived(1000 + MOORED_MS + 1, members, me)).toEqual([]);
    harbor.join({ sailedAt: 7000, riders: [ben] });
    expect(harbor.takeArrived(7000 + MOORED_MS, members, me)).toEqual(["旅人"]);
  });

  test("自分と、もう町を出た人の名前は出さない", () => {
    const harbor = new Harbor();
    harbor.enter(both, 1000);
    expect(harbor.takeArrived(1000 + MOORED_MS, new Map([[ann, members.get(ann)!]]), ann)).toEqual([]);
  });

  test("着いてからしばらくたって気づいたら、知らせない", () => {
    const harbor = new Harbor();
    harbor.join(both);
    expect(harbor.takeArrived(60_000, members, me)).toEqual([]);
    expect(harbor.takeArrived(60_001, members, me)).toEqual([]);
  });

  test("町に入る前に出ていた船の人は、知らせない", () => {
    const harbor = new Harbor();
    harbor.enter(undefined, 1500);
    harbor.join(both);
    expect(harbor.voyage).toBeNull();
    expect(harbor.takeArrived(1000 + MOORED_MS, members, me)).toEqual([]);
  });

  test("文は、人数に合わせる", () => {
    expect(arrivalNews(["octocat"])).toBe("octocatさんが船で着きました");
    expect(arrivalNews(["octocat", "旅人"])).toBe("octocatさんと旅人さんが船で着きました");
    expect(arrivalNews(["octocat", "旅人", "住人"])).toBe("octocatさんたち 3 人が船で着きました");
  });
});

test("船の上にいるのは、乗ったときのまま立っている人だけ", () => {
  const harbor = new Harbor(), aboard = (presence: Presence) => harbor.aboard(presence);
  harbor.join({ sailedAt: 1000, riders: [ann] });
  expect(aboard(person(ann, "octocat"))).toBe(true);
  // 歩いている。
  expect(aboard(person(ann, "octocat", [{ x: 12, y: 36 }, { x: 14, y: 36 }], 1500))).toBe(false);
  // 歩いて、止まった。つなぎ直した。
  expect(aboard(person(ann, "octocat", [{ x: 14, y: 36 }], 1000 + OUTBOUND_MS + 10))).toBe(false);
});
