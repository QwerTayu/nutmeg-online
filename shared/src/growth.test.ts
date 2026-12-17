import { describe, expect, test } from "vitest";
import type { ActivityKind } from "./activity";
import { type CountedActivity, RESOURCES, facilityAt, growTown } from "./growth";

const now = Date.parse("2026-12-17T12:00:00Z");
const none = new Set<number>();

function activity(id: number, kind: ActivityKind, name = "テスト"): CountedActivity {
  return { id, name, kind, amount: RESOURCES[kind] };
}

describe("RESOURCES", () => {
  // PLAN.md の仮の量: push 1、レビュー 2、マージされた PR 5。
  test("gives the provisional amounts from the plan", () => {
    expect(RESOURCES).toEqual({ push: 1, pull_request_review: 2, pull_request_merged: 5 });
  });
});

describe("facilityAt", () => {
  // 1 段 10 資源で 5 段。
  test.each([
    [0, { stage: 0, progress: 0 }],
    [5, { stage: 0, progress: 5 }],
    [10, { stage: 1, progress: 0 }],
    [23, { stage: 2, progress: 3 }],
    [49, { stage: 4, progress: 9 }],
    [50, { stage: 5, progress: 0 }],
  ])("%i resources built is %o", (built, facility) => {
    expect(facilityAt(built)).toEqual(facility);
  });
});

describe("growTown", () => {
  test("a merged PR adds 5 toward the next stage and says so", () => {
    expect(growTown(0, [activity(1, "pull_request_merged")], none, now)).toEqual({
      built: 5,
      grew: [
        {
          facility: { stage: 0, progress: 5 },
          news: { id: 1, at: now, text: "テスト さんの PR がマージされ、時計塔に資源が 5 届いた（次の段まで 5/10）" },
        },
      ],
    });
  });

  test("an activity that fills a stage builds it", () => {
    const { built, grew } = growTown(5, [activity(2, "pull_request_merged")], none, now);
    expect(built).toBe(10);
    expect(grew.map((g) => [g.facility, g.news.text])).toEqual([
      [{ stage: 1, progress: 0 }, "テスト さんの PR がマージされ、時計塔が 1 段建った（1/5）"],
    ]);
  });

  test("a review and a push add 2 and 1, in the order they came", () => {
    const { built, grew } = growTown(10, [activity(3, "pull_request_review", "モナ"), activity(4, "push", "オクト")], none, now);
    expect(built).toBe(13);
    expect(grew.map((g) => [g.facility, g.news.text])).toEqual([
      [{ stage: 1, progress: 2 }, "モナ さんがレビューし、時計塔に資源が 2 届いた（次の段まで 2/10）"],
      [{ stage: 1, progress: 3 }, "オクト さんが push し、時計塔に資源が 1 届いた（次の段まで 3/10）"],
    ]);
  });

  test("the activity that fills the last stage finishes the tower, and the extra is not kept", () => {
    const { built, grew } = growTown(48, [activity(5, "pull_request_merged")], none, now);
    expect(built).toBe(50);
    expect(grew.map((g) => [g.facility, g.news.text])).toEqual([
      [{ stage: 5, progress: 0 }, "テスト さんの PR がマージされ、時計塔ができあがった（5/5）"],
    ]);
  });

  test("after the tower is finished, activity adds nothing but is still news", () => {
    const { built, grew } = growTown(50, [activity(6, "push")], none, now);
    expect(built).toBe(50);
    expect(grew.map((g) => [g.facility, g.news.text])).toEqual([[{ stage: 5, progress: 0 }, "テスト さんが push した"]]);
  });

  test("an activity already counted is not counted again", () => {
    expect(growTown(5, [activity(7, "pull_request_merged")], new Set([7]), now)).toEqual({ built: 5, grew: [] });
  });

  test("the same activity twice in one batch is counted once", () => {
    const { built, grew } = growTown(0, [activity(8, "push"), activity(8, "push")], none, now);
    expect(built).toBe(1);
    expect(grew).toHaveLength(1);
  });

  test("a long display name is cut in the news", () => {
    const { grew } = growTown(0, [activity(9, "push", "あ".repeat(30))], none, now);
    expect(grew[0]?.news.text).toBe(`${"あ".repeat(20)}… さんが push し、時計塔に資源が 1 届いた（次の段まで 1/10）`);
  });
});
