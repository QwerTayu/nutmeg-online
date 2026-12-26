import { expect, test } from "vitest";
import { newsRows } from "./news-rows";

const at = (text: string) => new Date(`${new Date().toDateString()} ${text}`).getTime();
// 1 字を 1 とする幅。
const measure = (s: string) => s.length;

test("新しい速報を上にして、時刻を付けて折り返す", () => {
  const rows = newsRows([{ id: 1, at: at("09:05"), text: "octocat が push した" }, { id: 2, at: at("12:34"), text: "レビューした" }], 14, measure);
  expect(rows[0]).toEqual({ id: 2, text: "12:34 レビューした", first: true });
  expect(rows.slice(1).map(({ id }) => id)).toEqual([1, 1]);
  expect(rows.slice(1).map(({ first }) => first)).toEqual([true, false]);
  expect(rows.slice(1).map(({ text }) => text).join("")).toMatch(/^09:05 octocat\s?が\s?push した$/);
  for (const { text } of rows) expect(text.length).toBeLessThanOrEqual(14);
});

test("速報がなければ、その旨を出す", () => {
  expect(newsRows([], 14, measure)).toEqual([{ id: null, text: "速報はまだありません", first: false }]);
});
