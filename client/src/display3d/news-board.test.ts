import type { NewsItem } from "@nutmeg/shared";
import { Group, type Mesh, type MeshLambertMaterial } from "three";
import { afterEach, describe, expect, test, vi } from "vitest";
import { fader } from "../town3d-world/veil";
import { NewsBoard } from "./news-board";

afterEach(() => { vi.unstubAllGlobals(); });

// 1 字の幅が、字の大きさと同じになる canvas。
function stubCanvas(): void {
  const context = () => {
    let size = 0;
    return new Proxy({}, {
      get: (_, key) => key === "measureText" ? (text: string) => ({ width: text.length * size }) : () => {},
      set: (_, key, value) => {
        if (key === "font") size = Number(/([\d.]+)px/.exec(String(value))![1]);
        return true;
      },
    });
  };
  vi.stubGlobal("document", { createElement: () => { const g = context(); return { width: 0, height: 0, getContext: () => g }; } });
}
const item = (id: number): NewsItem => ({ id, text: `octocat が ${id} つ目の荷を降ろした`, at: id });

test("いちばん上を見ている間に速報が届いたら、少しなぞってあっても、新しい速報を出す", () => {
  stubCanvas();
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

describe("掲示板に寄っている間", () => {
  // from 行目からの文。折り返したところの空白は落ちるので、空白を除いて比べる。
  const textFrom = ({ rows }: { rows: readonly string[] }, from = 0) => rows.slice(from).join("").replace(/\s/g, "");
  // いちばん上に出ている行からの文。
  const reading = (board: NewsBoard) => textFrom(board.drawn(), board.drawn().top);
  const news = Array.from({ length: 10 }, (_, i) => item(i + 1));
  function near() {
    stubCanvas();
    const board = new NewsBoard();
    board.show(news);
    return { board, far: board.drawn(), approach: (share = 1, face = 382) => board.approach(share, face, 3) };
  }

  test("掲示板が半透明になっても、重ねた面は濃いままで、次に寄ったときは新しい絵を出す", () => {
    const { board, approach } = near(), group = new Group().add(board.face), fade = fader(group);
    const over = board.face.children[0] as Mesh<never, MeshLambertMaterial>;
    approach();
    const first = over.material.map!, dispose = vi.spyOn(first, "dispose");
    board.leave();
    fade(0.5);
    expect(board.face.material.opacity).toBe(0.5);
    expect(over.material.opacity).toBe(1);
    board.putAway();
    expect(dispose).toHaveBeenCalled();
    approach();
    expect(over.visible).toBe(true);
    expect(over.material.map).not.toBe(first);
    expect(over.material.opacity).toBe(1);
  });

  test("小さい字に書き直して、8 行を出す。戻り終えると、もとの 4 行に戻る", () => {
    const { board, far, approach } = near();
    approach();
    const close = board.drawn();
    expect(far.visible).toBe(4);
    expect(close.visible).toBe(8);
    expect(close.rows.length).toBeLessThan(far.rows.length);
    expect(textFrom(close)).toBe(textFrom(far));
    board.leave();
    board.putAway();
    expect(board.drawn()).toEqual(far);
  });

  test("なぞった長さの分だけ送り、いちばん上では新しい速報を出し、下を読んでいる間は行を動かさない", () => {
    const { board, approach } = near();
    approach();
    board.show([...news, item(11)]);
    expect(board.drawn().top).toBe(0);
    expect(reading(board)).toMatch(/^[\d/:]+octocatが11つ目/);
    // 1 行は、面の幅 382 で約 21 CSS px。
    board.scrollBy(21 * 3);
    expect(board.drawn().top).toBe(3);
    const before = reading(board);
    board.show([...news, item(11), item(12)]);
    expect(reading(board)).toBe(before);
  });

  test("遠くから見て送ってあったところから読み始め、寄って読んだところを、遠くから見る板にも残す", () => {
    const { board, approach } = near();
    board.scrollBy(10_000);
    const old = board.drawn();
    expect(old.top).toBeGreaterThan(0);
    approach();
    expect(board.drawn().top).toBeGreaterThan(0);
    board.scrollBy(-10_000);
    expect(board.drawn().top).toBe(0);
    board.leave();
    board.putAway();
    expect(board.drawn().top).toBe(0);
  });

  test("寄っている間に送らなければ、遠くから見る板の行は動かない", () => {
    const { board, approach } = near();
    board.scrollBy(12);
    const before = board.drawn();
    approach();
    board.leave();
    board.putAway();
    expect(board.drawn()).toEqual(before);
  });

  test("寄っている間に画面の大きさが変わっても、読んでいた速報から書き直す", () => {
    const { board, approach } = near();
    approach();
    board.scrollBy(21 * 8);
    const item = () => /(\d+)つ目/.exec(reading(board))![1], before = item();
    expect(before).not.toBe("10");
    approach(1, 240);
    expect(board.drawn().visible).toBe(4);
    expect(item()).toBe(before);
  });
});
