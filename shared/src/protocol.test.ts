import { describe, expect, test } from "vitest";
import { MAX_SAY_LENGTH, githubMemberId, parseClientMessage, parseMemberId } from "./protocol";

describe("parseMemberId", () => {
  test("reads a UUID", () => {
    expect(parseMemberId("0b7f5c2e-3d4a-4f1b-9c8d-6e5f4a3b2c1d")).toBe("0b7f5c2e-3d4a-4f1b-9c8d-6e5f4a3b2c1d");
  });

  test("reads an upper-case UUID as the same id", () => {
    expect(parseMemberId("0B7F5C2E-3D4A-4F1B-9C8D-6E5F4A3B2C1D")).toBe("0b7f5c2e-3d4a-4f1b-9c8d-6e5f4a3b2c1d");
  });

  test.each([
    ["no id", null],
    ["an empty id", ""],
    ["a word", "not-a-uuid"],
    ["a UUID without dashes", "0b7f5c2e3d4a4f1b9c8d6e5f4a3b2c1d"],
    ["a UUID in braces", "{0b7f5c2e-3d4a-4f1b-9c8d-6e5f4a3b2c1d}"],
    ["a UUID with a trailing character", "0b7f5c2e-3d4a-4f1b-9c8d-6e5f4a3b2c1dx"],
    ["a UUID with a non-hex digit", "0b7f5c2e-3d4a-4f1b-9c8d-6e5f4a3b2c1g"],
  ])("rejects %s", (_, raw) => {
    expect(parseMemberId(raw)).toBeNull();
  });
});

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
  test("reads a move with its path", () => {
    const raw = JSON.stringify({
      t: "move",
      path: [
        { x: 1, y: 2 },
        { x: 2, y: 2 },
      ],
    });
    expect(parseClientMessage(raw)).toEqual({
      t: "move",
      path: [
        { x: 1, y: 2 },
        { x: 2, y: 2 },
      ],
    });
  });

  test("keeps only the coordinates of each tile", () => {
    const raw = JSON.stringify({ t: "move", path: [{ x: 1, y: 2, junk: "x".repeat(1000) }], extra: true });
    expect(parseClientMessage(raw)).toEqual({ t: "move", path: [{ x: 1, y: 2 }] });
  });

  test("reads say and stamp", () => {
    expect(parseClientMessage(JSON.stringify({ t: "say", text: "こんにちは" }))).toEqual({ t: "say", text: "こんにちは" });
    expect(parseClientMessage(JSON.stringify({ t: "stamp", id: "clap" }))).toEqual({ t: "stamp", id: "clap" });
  });

  test.each([
    ["not JSON", "{"],
    ["a JSON array", "[]"],
    ["JSON null", "null"],
    ["an unknown type", JSON.stringify({ t: "teleport", path: [{ x: 1, y: 1 }] })],
    ["a move without a path", JSON.stringify({ t: "move" })],
    ["a move with an empty path", JSON.stringify({ t: "move", path: [] })],
    ["a move with a fractional tile", JSON.stringify({ t: "move", path: [{ x: 1.5, y: 1 }] })],
    ["a move with a string coordinate", JSON.stringify({ t: "move", path: [{ x: "1", y: 1 }] })],
    ["a move with a null tile", JSON.stringify({ t: "move", path: [null] })],
    ["an empty say", JSON.stringify({ t: "say", text: "" })],
    ["a say over the length cap", JSON.stringify({ t: "say", text: "あ".repeat(MAX_SAY_LENGTH + 1) })],
    ["a stamp with a strange id", JSON.stringify({ t: "stamp", id: "<script>" })],
  ])("rejects %s", (_, raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  test("rejects a binary frame", () => {
    expect(parseClientMessage(new ArrayBuffer(8))).toBeNull();
  });
});
