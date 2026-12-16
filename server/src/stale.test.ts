import { STALE_AFTER_MS } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { isStale } from "./stale";

const acceptedAt = Date.UTC(2026, 11, 16, 12);

describe("isStale", () => {
  test("keeps a socket that has not pinged yet until a minute after it was accepted", () => {
    expect(STALE_AFTER_MS).toBe(60_000);
    expect(isStale({ acceptedAt, lastPingAt: null, now: acceptedAt + 60_000 })).toBe(false);
    expect(isStale({ acceptedAt, lastPingAt: null, now: acceptedAt + 60_001 })).toBe(true);
  });

  test("counts from the last ping, however long ago the socket was accepted", () => {
    const lastPingAt = acceptedAt + 10 * 60_000;
    expect(isStale({ acceptedAt, lastPingAt, now: lastPingAt + 60_000 })).toBe(false);
    expect(isStale({ acceptedAt, lastPingAt, now: lastPingAt + 60_001 })).toBe(true);
  });
});
