import { describe, expect, test } from "vitest";
import {
  MAX_SAY_LENGTH,
  STAMPS,
  STAMP_IDS,
  TALK_LIMIT,
  TALK_WINDOW_MS,
  type TalkLog,
  admitTalk,
  isStampId,
  normalizeSay,
  talkOpensAt,
} from "./talk";

describe("normalizeSay", () => {
  test.each([
    ["trims the ends", "  こんにちは  ", "こんにちは"],
    ["joins lines with one space", "おはよう\n\nみなさん\r\n今日も", "おはよう みなさん 今日も"],
    ["collapses tabs, runs of spaces and full-width spaces", "a\t\tb   c　　d", "a b c d"],
    ["turns control characters into a space", "a\u0000\u0007b", "a b"],
    ["keeps emoji joined with zero-width joiners", "👨‍👩‍👧 です", "👨‍👩‍👧 です"],
  ])("%s", (_, raw, expected) => {
    expect(normalizeSay(raw)).toBe(expected);
  });

  test.each([
    ["an empty text", ""],
    ["only spaces and newlines", " \n\t　 "],
    ["one character over the cap", "あ".repeat(MAX_SAY_LENGTH + 1)],
    ["one emoji over the cap", "😀".repeat(MAX_SAY_LENGTH + 1)],
  ])("rejects %s", (_, raw) => {
    expect(normalizeSay(raw)).toBeNull();
  });

  test("counts an emoji as one character", () => {
    const text = "😀".repeat(MAX_SAY_LENGTH);
    expect(normalizeSay(text)).toBe(text);
  });

  test("measures the length after collapsing the spaces", () => {
    const text = `${"あ".repeat(MAX_SAY_LENGTH - 2)}${" ".repeat(50)}い`;
    expect(normalizeSay(text)).toBe(`${"あ".repeat(MAX_SAY_LENGTH - 2)} い`);
  });
});

describe("isStampId", () => {
  test("accepts every stamp in the list", () => {
    expect(STAMP_IDS).toHaveLength(24);
    expect(STAMP_IDS).toEqual([
      "wave", "thumbsup", "clap", "laugh", "party", "pray", "thinking", "sweat",
      "smile", "sad", "surprised", "sleepy", "angry", "love", "fire", "eyes",
      "sparkle", "perfect", "strong", "sorry", "coffee", "rocket", "bug", "done",
    ]);
    expect(STAMP_IDS.length).toBe(Object.keys(STAMPS).length);
    for (const id of STAMP_IDS) expect(isStampId(id)).toBe(true);
  });

  test.each([["nope"], [""], ["__proto__"], ["constructor"], ["toString"], ["hasOwnProperty"], [1], [null]])(
    "rejects %j",
    (id) => {
      expect(isStampId(id)).toBe(false);
    },
  );
});

describe("admitTalk", () => {
  // start から 100 ms ごとに n 回話したときの記録。
  function talked(n: number, start = 0): TalkLog {
    let log: TalkLog = [];
    for (let i = 0; i < n; i++) {
      const next = admitTalk(log, start + i * 100);
      if (next === null) throw new Error(`${i + 1} 回目が断られた`);
      log = next;
    }
    return log;
  }

  test(`accepts ${TALK_LIMIT} in a row and rejects the next one inside the window`, () => {
    const log = talked(TALK_LIMIT);
    expect(admitTalk(log, TALK_LIMIT * 100)).toBeNull();
    expect(admitTalk(log, TALK_WINDOW_MS - 1)).toBeNull();
  });

  test("accepts again once the oldest one has left the window", () => {
    const log = talked(TALK_LIMIT);
    expect(admitTalk(log, TALK_WINDOW_MS)).not.toBeNull();
  });

  test("does not count a rejected one", () => {
    const log = talked(TALK_LIMIT);
    for (let t = 600; t < TALK_WINDOW_MS; t += 500) expect(admitTalk(log, t)).toBeNull();
    // 断った間に送った分を数えていれば、ここでも断られる。
    expect(admitTalk(log, TALK_WINDOW_MS)).not.toBeNull();
  });

  test("slides: after the window opens, one more is allowed per old one that leaves", () => {
    let log = talked(TALK_LIMIT);
    const reopened = admitTalk(log, TALK_WINDOW_MS);
    expect(reopened).not.toBeNull();
    log = reopened ?? log;
    // 2 回目（100 ms）はまだ窓の中にあるので、すぐには次を受けない。
    expect(admitTalk(log, TALK_WINDOW_MS + 50)).toBeNull();
    expect(admitTalk(log, TALK_WINDOW_MS + 100)).not.toBeNull();
  });

  test("keeps the log no longer than the limit", () => {
    let log: TalkLog = [];
    for (let t = 0; t < 10 * TALK_WINDOW_MS; t += 1000) log = admitTalk(log, t) ?? log;
    expect(log.length).toBeLessThanOrEqual(TALK_LIMIT);
  });
});

describe("talkOpensAt", () => {
  test("is now while under the limit", () => {
    expect(talkOpensAt([], 500)).toBe(500);
    expect(talkOpensAt([0, 100, 200, 300], 400)).toBe(400);
  });

  test("is the time the oldest one leaves the window when at the limit", () => {
    const log = [1000, 1100, 1200, 1300, 1400];
    const opensAt = talkOpensAt(log, 1500);
    expect(opensAt).toBe(1000 + TALK_WINDOW_MS);
    expect(admitTalk(log, opensAt - 1)).toBeNull();
    expect(admitTalk(log, opensAt)).not.toBeNull();
  });

  // 画面は、サーバーに届くまでの遅れを見込んで、長い窓で数える。
  test("with a longer window, waits that much longer, and the server takes what it then sends", () => {
    const longer = TALK_WINDOW_MS + 500;
    const log = [1000, 1100, 1200, 1300, 1400];
    const opensAt = talkOpensAt(log, 1500, longer);
    expect(opensAt).toBe(1000 + longer);
    expect(admitTalk(log, opensAt - 1, longer)).toBeNull();
    // 送ってから届くまでの遅れが、1 回目と今回とで 500 ms まで違っても、サーバーは受ける。
    const arrivals = log.map((at) => at + 500);
    expect(admitTalk(arrivals, opensAt)).not.toBeNull();
  });
});
