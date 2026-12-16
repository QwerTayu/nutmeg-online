import { parseMemberId } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { savedMemberId } from "./member-id";

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe("savedMemberId", () => {
  test("makes an id the server accepts, and keeps it", () => {
    const storage = memoryStorage();
    const id = savedMemberId(storage);
    expect(parseMemberId(id)).toBe(id);
    expect(savedMemberId(storage)).toBe(id);
  });

  test("makes a different id in another browser", () => {
    expect(savedMemberId(memoryStorage())).not.toBe(savedMemberId(memoryStorage()));
  });

  test("replaces a saved id the server would refuse", () => {
    const storage = memoryStorage({ "nutmeg-online:id": "not-a-uuid" });
    const id = savedMemberId(storage);
    expect(parseMemberId(id)).toBe(id);
    expect(savedMemberId(storage)).toBe(id);
  });
});
