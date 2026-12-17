import { describe, expect, test } from "vitest";
import { wrapText } from "./wrap";

const graphemes = (s: string) => [...new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(s)].length;
// 1 字（書記素）を 10 px として測る。幅 100 px なら 1 行に 10 字。
const measure = (s: string) => graphemes(s) * 10;
const WIDTH = 100;

describe("wrapText", () => {
  test("keeps a short text on one line", () => {
    expect(wrapText("やあ", WIDTH, measure)).toEqual(["やあ"]);
  });

  test("breaks a long Japanese sentence into lines that fit, losing no character", () => {
    const text = "あとから来た吹き出しは、前のものに替わる。今日は広場で集まりましょう";
    const lines = wrapText(text, WIDTH, measure);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(WIDTH);
    expect(lines.join("")).toBe(text);
  });

  test("breaks between English words and drops the space at the break", () => {
    expect(wrapText("review my pull request please", WIDTH, measure)).toEqual(["review my", "pull", "request", "please"]);
  });

  test("splits a word wider than the line by characters", () => {
    expect(wrapText("abcdefghijklmnopqrstuvwxyz", WIDTH, measure)).toEqual(["abcdefghij", "klmnopqrst", "uvwxyz"]);
  });

  test("never splits an emoji, even one made of several code points", () => {
    const text = "😀".repeat(7) + "👨‍👩‍👧".repeat(7);
    const lines = wrapText(text, WIDTH, measure);
    for (const line of lines) {
      expect(measure(line)).toBeLessThanOrEqual(WIDTH);
      // 片割れのサロゲートや、途中で切れた ZWJ の並びがない。
      expect(line).toMatch(/^(?:😀|👨‍👩‍👧)+$/u);
    }
    expect(lines.join("")).toBe(text);
  });
});
