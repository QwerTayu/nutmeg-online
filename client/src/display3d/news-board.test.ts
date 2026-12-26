import type { NewsItem } from "@nutmeg/shared";
import { afterEach, expect, test, vi } from "vitest";
import { NewsBoard } from "./news-board";

afterEach(() => { vi.unstubAllGlobals(); });

test("いちばん上を見ている間に速報が届いたら、少しなぞってあっても、新しい速報を出す", () => {
  const draw = new Proxy({}, { get: (_, key) => key === "measureText" ? (text: string) => ({ width: text.length * 38 }) : () => {}, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => draw }) });
  const item = (id: number): NewsItem => ({ id, text: `octocat が ${id} つ目の荷を降ろした`, at: id });
  const board = new NewsBoard(), news = [1, 2, 3, 4].map(item);
  board.show(news);
  board.scrollBy(4);
  expect(board.drawn().scroll.offset).toBeGreaterThan(0);
  expect(board.drawn().top).toBe(0);
  board.show([...news, item(5)]);
  expect(board.drawn().top).toBe(0);
  // 古い速報を読んでいる間は、読んでいる行を動かさない。
  board.scrollBy(60);
  const { rows, top } = board.drawn();
  expect(top).toBeGreaterThan(0);
  board.show([...news, item(5), item(6)]);
  expect(board.drawn().rows[board.drawn().top]).toBe(rows[top]);
});
