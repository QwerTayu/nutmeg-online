import { describe, expect, test } from "vitest";
import { type TalkColumn, stackTalk } from "./stack";

const GAP = 2;

// x を真ん中にした、幅 width・高さ height の列。bottom は名前の札のすぐ上。
function column(id: string, at: number, x: number, bottom: number, width = 80, height = 30): TalkColumn {
  return { id, at, left: x - width / 2, right: x + width / 2, bottom, height };
}

// 上げたあとの列の四角。
function placed(columns: readonly TalkColumn[], lifts: ReadonlyMap<string, number>) {
  return columns.map((c) => {
    const bottom = c.bottom - (lifts.get(c.id) ?? 0);
    return { id: c.id, left: c.left, right: c.right, top: bottom - c.height, bottom };
  });
}

function overlapping(columns: readonly TalkColumn[], lifts: ReadonlyMap<string, number>): string[] {
  const boxes = placed(columns, lifts);
  return boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
      .map((b) => `${a.id}-${b.id}`),
  );
}

describe("stackTalk", () => {
  test("leaves a lone column over its own head", () => {
    expect(stackTalk([column("a", 0, 100, 200)], GAP).get("a")).toBe(0);
  });

  test("leaves columns that do not overlap where they are", () => {
    const columns = [column("a", 0, 100, 200), column("b", 1, 300, 200)];
    const lifts = stackTalk(columns, GAP);
    expect([lifts.get("a"), lifts.get("b")]).toEqual([0, 0]);
  });

  // となりのマス（44 CSS px、町の 32 px 離れた）2 人の吹き出しは、横に重なる。
  test("puts the later of two neighbours' columns right above the earlier one", () => {
    const columns = [column("later", 5, 132, 200), column("earlier", 1, 100, 200)];
    const lifts = stackTalk(columns, GAP);
    expect(lifts.get("earlier")).toBe(0);
    expect(placed(columns, lifts).find((c) => c.id === "later")?.bottom).toBe(200 - 30 - GAP);
    expect(overlapping(columns, lifts)).toEqual([]);
  });

  test("keeps stacking a third column above both", () => {
    const columns = [column("a", 1, 100, 200), column("b", 2, 132, 200), column("c", 3, 116, 200)];
    const lifts = stackTalk(columns, GAP);
    expect(overlapping(columns, lifts)).toEqual([]);
    expect(placed(columns, lifts).map((c) => c.bottom)).toEqual([200, 168, 136]);
  });

  // 上の段の人の吹き出しは、もとから上にある。下の段の人のものが、あとから出て重なれば、さらに上に行く。
  test("lifts a later column past an earlier one that stands higher up", () => {
    const columns = [column("up", 1, 100, 168), column("down", 2, 100, 190)];
    const lifts = stackTalk(columns, GAP);
    expect(overlapping(columns, lifts)).toEqual([]);
    expect(lifts.get("up")).toBe(0);
    expect(placed(columns, lifts).find((c) => c.id === "down")?.bottom).toBe(168 - 30 - GAP);
  });

  test("never moves a column down or sideways", () => {
    const columns = [column("a", 3, 100, 200), column("b", 2, 120, 190, 120, 50), column("c", 1, 90, 210, 60, 10)];
    const lifts = stackTalk(columns, GAP);
    expect([...lifts.values()].every((lift) => lift >= 0)).toBe(true);
    expect(overlapping(columns, lifts)).toEqual([]);
  });

  test("decides ties by id, so every screen stacks the same way", () => {
    const one = stackTalk([column("a", 1, 100, 200), column("b", 1, 120, 200)], GAP);
    const other = stackTalk([column("b", 1, 120, 200), column("a", 1, 100, 200)], GAP);
    expect(one).toEqual(other);
    expect(one.get("a")).toBe(0);
  });
});
