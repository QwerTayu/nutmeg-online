import { describe, expect, test } from "vitest";
import { type MemberId, githubMemberId } from "./protocol";
import { type VisitRow, type VisitTotals, foldVisits, jstDay, planEnter, visitorsAt } from "./visits";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// 日本時間の「2026-12-17 10:00」を、ミリ秒の時刻にする。
function jst(text: string): number {
  return Date.parse(`${text.replace(" ", "T")}:00+09:00`);
}

function member(id: number): MemberId {
  const memberId = githubMemberId(id);
  if (memberId === null) throw new Error(`bad id ${id}`);
  return memberId;
}

const mona = member(101);
const kuro = member(102);
const sora = member(103);
const NAMES = new Map([
  [mona, "モナ"],
  [kuro, "クロ"],
  [sora, "ソラ"],
]);

let nextId = 1;
function row(memberId: MemberId, enteredAt: number, leftAt: number | null): VisitRow {
  return { id: nextId++, memberId, name: NAMES.get(memberId) ?? "?", enteredAt, leftAt };
}

// 町の Durable Object と同じく、まとめた人の数字を書き直し、まとめた行を消す。
function stored(rows: readonly VisitRow[], totals: readonly VisitTotals[], now: number) {
  const result = foldVisits(rows, totals, now);
  const merged = new Map(totals.map((total) => [total.memberId, total]));
  for (const total of result.totals) merged.set(total.memberId, total);
  return { rows: rows.filter((r) => !result.folded.includes(r.id)), totals: [...merged.values()], result };
}

describe("jstDay", () => {
  test("starts a new day at midnight in Japan, which is 15:00 UTC", () => {
    expect(jst("2026-12-18 00:00")).toBe(Date.parse("2026-12-17T15:00:00Z"));
    expect(jstDay(jst("2026-12-18 00:00"))).toBe(jstDay(jst("2026-12-17 23:59")) + 1);
    expect(jstDay(jst("2026-12-18 23:59"))).toBe(jstDay(jst("2026-12-18 00:00")));
  });
});

describe("planEnter", () => {
  const now = jst("2026-12-17 20:00");

  test("opens a visit for someone who has never come", () => {
    expect(planEnter(null, now, true)).toEqual({ t: "open" });
  });

  test("keeps the same visit when the member opens another screen while still here", () => {
    expect(planEnter({ id: 7, leftAt: null }, now, true)).toEqual({ t: "stay" });
  });

  test("continues the previous visit when the member comes back within 2 minutes", () => {
    expect(planEnter({ id: 7, leftAt: now - MINUTE }, now, true)).toEqual({ t: "reopen", id: 7 });
  });

  test("continues the previous visit when the member comes back exactly 2 minutes later", () => {
    expect(planEnter({ id: 7, leftAt: now - 2 * MINUTE }, now, true)).toEqual({ t: "reopen", id: 7 });
  });

  test("opens a new visit when the member comes back just over 2 minutes later", () => {
    expect(planEnter({ id: 7, leftAt: now - 2 * MINUTE - 1 }, now, true)).toEqual({ t: "open" });
  });

  test("forgets a member who turned recording off instead of recording them", () => {
    expect(planEnter(null, now, false)).toEqual({ t: "forget" });
    expect(planEnter({ id: 7, leftAt: null }, now, false)).toEqual({ t: "forget" });
    expect(planEnter({ id: 7, leftAt: now - MINUTE }, now, false)).toEqual({ t: "forget" });
  });
});

describe("visitorsAt", () => {
  test("lists who came in the last 24 hours with their times, the people still here first", () => {
    const now = jst("2026-12-17 22:00");
    const rows = [
      row(mona, jst("2026-12-17 10:00"), jst("2026-12-17 10:30")),
      row(kuro, jst("2026-12-17 11:00"), null),
      row(mona, jst("2026-12-17 21:00"), jst("2026-12-17 21:40")),
      row(sora, jst("2026-12-15 10:00"), jst("2026-12-15 11:00")),
    ];
    expect(visitorsAt(rows, [], now)).toEqual([
      { memberId: kuro, name: "クロ", visits: [{ enteredAt: jst("2026-12-17 11:00"), leftAt: null }], days: 1, totalMs: 11 * HOUR },
      {
        memberId: mona,
        name: "モナ",
        visits: [
          { enteredAt: jst("2026-12-17 10:00"), leftAt: jst("2026-12-17 10:30") },
          { enteredAt: jst("2026-12-17 21:00"), leftAt: jst("2026-12-17 21:40") },
        ],
        days: 1,
        totalMs: 70 * MINUTE,
      },
    ]);
  });

  test("puts the most recent leaver first among those who left, and orders people still here by name", () => {
    const now = jst("2026-12-17 22:00");
    const rows = [
      row(mona, jst("2026-12-17 09:00"), jst("2026-12-17 12:00")),
      row(sora, jst("2026-12-17 10:00"), jst("2026-12-17 13:00")),
      row(kuro, jst("2026-12-17 21:00"), null),
      row(mona, jst("2026-12-17 21:30"), null),
    ];
    expect(visitorsAt(rows, [], now).map((v) => v.name)).toEqual(["クロ", "モナ", "ソラ"]);
    expect(visitorsAt(rows.slice(0, 2), [], now).map((v) => v.name)).toEqual(["ソラ", "モナ"]);
  });

  test("counts a date in Japan once however many times the member came that day", () => {
    const now = jst("2026-12-17 23:00");
    const rows = [
      row(mona, jst("2026-12-17 09:00"), jst("2026-12-17 10:00")),
      row(mona, jst("2026-12-17 20:00"), jst("2026-12-17 21:00")),
    ];
    expect(visitorsAt(rows, [], now)[0]).toMatchObject({ days: 1, totalMs: 2 * HOUR });
  });

  test("counts both dates for a visit across midnight in Japan", () => {
    const now = jst("2026-12-18 01:00");
    const rows = [row(mona, jst("2026-12-17 23:30"), jst("2026-12-18 00:30"))];
    expect(visitorsAt(rows, [], now)[0]).toMatchObject({ days: 2, totalMs: HOUR });
  });

  test("counts dates by the calendar in Japan, not in UTC", () => {
    const now = Date.parse("2026-12-18T12:00:00Z");
    // 同じ UTC の日付（12-17）でも、日本時間では 12-17 の 23:30 と 12-18 の 00:30 で、2 日。
    const acrossJapanMidnight = [
      row(mona, Date.parse("2026-12-17T14:30:00Z"), Date.parse("2026-12-17T14:40:00Z")),
      row(mona, Date.parse("2026-12-17T15:30:00Z"), Date.parse("2026-12-17T15:40:00Z")),
    ];
    // UTC の日付は 12-17 と 12-18 に分かれるが、日本時間ではどちらも 12-18 で、1 日。
    const sameJapanDay = [
      row(kuro, Date.parse("2026-12-17T15:30:00Z"), Date.parse("2026-12-17T15:40:00Z")),
      row(kuro, Date.parse("2026-12-18T10:00:00Z"), Date.parse("2026-12-18T10:10:00Z")),
    ];
    const byName = new Map(visitorsAt([...acrossJapanMidnight, ...sameJapanDay], [], now).map((v) => [v.name, v.days]));
    expect(byName).toEqual(new Map([["モナ", 2], ["クロ", 1]]));
  });

  test("shows a visit that began before the 24-hour cutoff and ended after it, and counts all of it", () => {
    const now = jst("2026-12-18 20:30");
    const rows = [row(mona, now - 30 * HOUR, now - 20 * HOUR)];
    expect(visitorsAt(rows, [], now)).toEqual([
      { memberId: mona, name: "モナ", visits: [{ enteredAt: now - 30 * HOUR, leftAt: now - 20 * HOUR }], days: 2, totalMs: 10 * HOUR },
    ]);
  });

  test("still shows someone who has been here for more than 24 hours, counting up to now", () => {
    const now = jst("2026-12-18 20:30");
    const rows = [row(mona, now - 30 * HOUR, null)];
    expect(visitorsAt(rows, [], now)).toEqual([
      { memberId: mona, name: "モナ", visits: [{ enteredAt: now - 30 * HOUR, leftAt: null }], days: 2, totalMs: 30 * HOUR },
    ]);
  });

  test("leaves out someone whose last visit ended exactly 24 hours ago, and shows one who left a moment later", () => {
    const now = jst("2026-12-18 20:00");
    const rows = [row(mona, now - 25 * HOUR, now - 24 * HOUR), row(kuro, now - 25 * HOUR, now - 24 * HOUR + 1)];
    expect(visitorsAt(rows, [], now).map((v) => v.name)).toEqual(["クロ"]);
  });

  test("adds the totals of older visits to the days and time of someone who came today", () => {
    const now = jst("2026-12-17 22:00");
    const totals: VisitTotals[] = [{ memberId: mona, days: 5, ms: 10 * HOUR, lastDay: jstDay(jst("2026-12-15 12:00")) }];
    const rows = [row(mona, jst("2026-12-17 20:00"), jst("2026-12-17 21:00"))];
    expect(visitorsAt(rows, totals, now)[0]).toMatchObject({ days: 6, totalMs: 11 * HOUR });
  });

  test("leaves out someone who has only totals and no visit in the last 24 hours", () => {
    const now = jst("2026-12-17 22:00");
    const totals: VisitTotals[] = [{ memberId: mona, days: 5, ms: 10 * HOUR, lastDay: jstDay(jst("2026-12-15 12:00")) }];
    expect(visitorsAt([], totals, now)).toEqual([]);
  });
});

describe("foldVisits", () => {
  test("folds visits that ended more than 24 hours ago into the member's totals and deletes their rows", () => {
    const now = jst("2026-12-18 12:00");
    const old = row(mona, jst("2026-12-16 09:00"), jst("2026-12-16 10:00"));
    const today = row(mona, jst("2026-12-18 09:00"), jst("2026-12-18 10:00"));
    const { totals, folded } = foldVisits([old, today], [], now);
    expect(folded).toEqual([old.id]);
    expect(totals).toEqual([{ memberId: mona, days: 1, ms: HOUR, lastDay: jstDay(jst("2026-12-16 09:00")) }]);
  });

  test("keeps a visit that spans the 24-hour cutoff, a visit still open, and a visit that ended a moment inside the 24 hours", () => {
    const now = jst("2026-12-18 20:00");
    const rows = [
      row(mona, now - 30 * HOUR, now - 20 * HOUR),
      row(kuro, now - 30 * HOUR, null),
      row(sora, now - 25 * HOUR, now - 24 * HOUR + 1),
    ];
    expect(foldVisits(rows, [], now)).toEqual({ totals: [], folded: [] });
  });

  test("folds a visit that ended exactly 24 hours ago", () => {
    const now = jst("2026-12-18 20:00");
    const visit = row(mona, now - 25 * HOUR, now - 24 * HOUR);
    expect(foldVisits([visit], [], now).folded).toEqual([visit.id]);
  });

  test("does not count a day twice when an earlier visit that day was folded before", () => {
    const morning = row(mona, jst("2026-12-16 08:00"), jst("2026-12-16 09:00"));
    const evening = row(mona, jst("2026-12-16 20:00"), jst("2026-12-16 21:00"));
    const first = stored([morning, evening], [], jst("2026-12-17 10:00"));
    expect(first.result.folded).toEqual([morning.id]);
    const second = stored(first.rows, first.totals, jst("2026-12-17 22:00"));
    expect(second.result.folded).toEqual([evening.id]);
    expect(second.totals).toEqual([{ memberId: mona, days: 1, ms: 2 * HOUR, lastDay: jstDay(jst("2026-12-16 12:00")) }]);
    const today = row(mona, jst("2026-12-17 21:00"), null);
    expect(visitorsAt([...second.rows, today], second.totals, jst("2026-12-17 22:00"))[0]).toMatchObject({
      days: 2,
      totalMs: 3 * HOUR,
    });
  });

  test("changes nothing when run again right away", () => {
    const now = jst("2026-12-18 12:00");
    const once = stored([row(mona, jst("2026-12-16 09:00"), jst("2026-12-16 10:00"))], [], now);
    const twice = stored(once.rows, once.totals, now);
    expect(twice.result).toEqual({ totals: [], folded: [] });
    expect(twice.totals).toEqual(once.totals);
  });

  test("does not change what anyone sees", () => {
    const now = jst("2026-12-19 12:00");
    const totals: VisitTotals[] = [{ memberId: kuro, days: 3, ms: 7 * HOUR, lastDay: jstDay(jst("2026-12-14 12:00")) }];
    const rows = [
      row(mona, jst("2026-12-16 23:30"), jst("2026-12-17 00:30")),
      row(mona, jst("2026-12-17 20:00"), jst("2026-12-17 21:00")),
      row(mona, jst("2026-12-18 11:00"), jst("2026-12-18 13:00")),
      row(mona, jst("2026-12-19 09:00"), null),
      row(kuro, jst("2026-12-15 10:00"), jst("2026-12-15 11:00")),
      row(kuro, jst("2026-12-19 08:00"), jst("2026-12-19 09:30")),
      row(sora, jst("2026-12-17 10:00"), jst("2026-12-17 10:05")),
    ];
    const before = visitorsAt(rows, totals, now);
    const after = stored(rows, totals, now);
    expect(after.result.folded.length).toBeGreaterThan(0);
    expect(visitorsAt(after.rows, after.totals, now)).toEqual(before);
    expect(before.map((v) => [v.name, v.days, v.totalMs])).toEqual([
      ["モナ", 4, 4 * HOUR + 3 * HOUR],
      ["クロ", 5, 7 * HOUR + HOUR + 1.5 * HOUR],
    ]);
  });
});
