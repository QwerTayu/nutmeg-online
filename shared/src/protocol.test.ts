import { describe, expect, test } from "vitest";
import { PING } from "./heartbeat";
import { botMemberId, githubMemberId, parseClientMessage } from "./protocol";
import { MAX_SAY_LENGTH, STAMP_IDS } from "./talk";

describe("githubMemberId", () => {
  test("writes a GitHub account id in decimal", () => {
    expect(githubMemberId(583231)).toBe("583231");
  });

  test.each([
    ["zero", 0],
    ["a negative id", -1],
    ["a fractional id", 1.5],
    ["an id past the safe integers", 2 ** 53],
    ["an id given as a string", "583231"],
    ["no id", undefined],
  ])("rejects %s", (_, raw) => {
    expect(githubMemberId(raw)).toBeNull();
  });
});

describe("parseClientMessage", () => {
  test("時計合わせには送った時刻が要る", () => {
    const request = { t: "clock", sentAt: 123 };
    expect(parseClientMessage(JSON.stringify(request))).toEqual(request);
    expect(parseClientMessage('{"t":"clock"}')).toBeNull();
    expect(parseClientMessage('{"t":"clock","sentAt":"123"}')).toBeNull();
  });

  test("reads a move with its map and path", () => {
    const raw = JSON.stringify({
      t: "move",
      map: "town",
      path: [
        { x: 1.0625, y: 2 },
        { x: 2, y: 2 },
      ],
    });
    expect(parseClientMessage(raw)).toEqual({
      t: "move",
      map: "town",
      path: [
        { x: 1.0625, y: 2 },
        { x: 2, y: 2 },
      ],
    });
  });

  test("keeps only the coordinates of each tile", () => {
    const raw = JSON.stringify({ t: "move", map: "town", path: [{ x: 1, y: 2, junk: "x".repeat(1000) }], extra: true });
    expect(parseClientMessage(raw)).toEqual({ t: "move", map: "town", path: [{ x: 1, y: 2 }] });
  });

  test("reads say and stamp", () => {
    expect(parseClientMessage(JSON.stringify({ t: "say", text: "こんにちは" }))).toEqual({ t: "say", voice: "mio", text: "こんにちは" });
    expect(parseClientMessage(JSON.stringify({ t: "stamp", id: "clap" }))).toEqual({ t: "stamp", id: "clap" });
  });

  test("reads a say as one line without the spaces around it", () => {
    const raw = JSON.stringify({ t: "say", text: "  おはよう\n\n  みなさん\t" });
    expect(parseClientMessage(raw)).toEqual({ t: "say", voice: "mio", text: "おはよう みなさん" });
  });

  test("reads a request for the visit history, keeping nothing else", () => {
    expect(parseClientMessage(JSON.stringify({ t: "history", since: 0 }))).toEqual({ t: "history" });
  });

  test.each(STAMP_IDS)("reads the stamp %s from the list", (id) => {
    expect(parseClientMessage(JSON.stringify({ t: "stamp", id }))).toEqual({ t: "stamp", id });
  });

  test.each([
    ["not JSON", "{"],
    ["a JSON array", "[]"],
    ["JSON null", "null"],
    ["an unknown type", JSON.stringify({ t: "teleport", path: [{ x: 1, y: 1 }] })],
    ["a move without a path", JSON.stringify({ t: "move", map: "town" })],
    ["a move without a map", JSON.stringify({ t: "move", path: [{ x: 1, y: 1 }] })],
    ["a move whose map is not a string", JSON.stringify({ t: "move", map: 1, path: [{ x: 1, y: 1 }] })],
    ["a move with an empty path", JSON.stringify({ t: "move", map: "town", path: [] })],
    ["a move off the grid", JSON.stringify({ t: "move", map: "town", path: [{ x: 1.51, y: 1 }] })],
    ["a move with a string coordinate", JSON.stringify({ t: "move", map: "town", path: [{ x: "1", y: 1 }] })],
    ["a move with a null tile", JSON.stringify({ t: "move", map: "town", path: [null] })],
    ["an empty say", JSON.stringify({ t: "say", text: "" })],
    ["a say of only spaces and newlines", JSON.stringify({ t: "say", text: " \n \t " })],
    ["a say whose text is not a string", JSON.stringify({ t: "say", text: 42 })],
    ["a say over the length cap", JSON.stringify({ t: "say", text: "あ".repeat(MAX_SAY_LENGTH + 1) })],
    ["a stamp with a strange id", JSON.stringify({ t: "stamp", id: "<script>" })],
    ["a stamp that is not in the list", JSON.stringify({ t: "stamp", id: "nope" })],
    ["a stamp named after an object property", JSON.stringify({ t: "stamp", id: "__proto__" })],
    ["a stamp without an id", JSON.stringify({ t: "stamp" })],
  ])("rejects %s", (_, raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  test("rejects a binary frame", () => {
    expect(parseClientMessage(new ArrayBuffer(8))).toBeNull();
  });

  // ping はサーバーのランタイムが自動で pong を返し、webSocketMessage に届かない（手元の wrangler dev で測った）。
  // 届いても、町のメッセージとしては読まない。
  test("ignores the heartbeat ping", () => {
    expect(parseClientMessage(PING)).toBeNull();
  });
});

test("ボットの ID はログインに使えず、画面からボットを名乗れない", () => {
  expect(githubMemberId(botMemberId("1"))).toBeNull();
  expect(parseClientMessage(JSON.stringify({ t: "say", bot: true, text: "波" }))).toEqual({ t: "say", voice: "mio", text: "波" });
});

test("keeps a move decision time including a fractional clock offset", () => {
  const move = { t: "move", map: "town", path: [{ x: 1, y: 2 }], decidedAt: 123.5 };
  expect(parseClientMessage(JSON.stringify(move))).toEqual(move);
});

test.each(["yamato", "mio", "unknown", 42])("声 %s を確かめる", voice => {
  expect(parseClientMessage(JSON.stringify({ t: "say", text: "波", voice })))
    .toMatchObject({ voice: voice === "yamato" ? "yamato" : "mio" });
});
