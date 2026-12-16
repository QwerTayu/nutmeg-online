import { PING_INTERVAL_MS, PONG_TIMEOUT_MS } from "@nutmeg/shared";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Heartbeat } from "./heartbeat";

describe("Heartbeat", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function started() {
    const ping = vi.fn();
    const dead = vi.fn();
    const heartbeat = new Heartbeat(ping, dead);
    heartbeat.start();
    return { ping, dead, heartbeat };
  }

  test("pings when it starts, then every interval while each ping gets its pong", () => {
    const { ping, dead, heartbeat } = started();
    expect(ping).toHaveBeenCalledTimes(1);
    for (let n = 2; n <= 6; n++) {
      vi.advanceTimersByTime(PONG_TIMEOUT_MS / 2);
      heartbeat.pong();
      vi.advanceTimersByTime(PING_INTERVAL_MS - PONG_TIMEOUT_MS / 2);
      expect(ping).toHaveBeenCalledTimes(n);
    }
    expect(dead).not.toHaveBeenCalled();
  });

  test("gives up when a ping gets no pong in time, and pings no more", () => {
    const { ping, dead } = started();
    vi.advanceTimersByTime(PONG_TIMEOUT_MS - 1);
    expect(dead).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dead).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PING_INTERVAL_MS * 5);
    expect(ping).toHaveBeenCalledTimes(1);
    expect(dead).toHaveBeenCalledTimes(1);
  });

  test("starting again does not double the pings", () => {
    const { ping, heartbeat } = started();
    heartbeat.pong();
    heartbeat.start();
    heartbeat.pong();
    vi.advanceTimersByTime(PING_INTERVAL_MS);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  test("pings no more and forgets a missing pong once stopped", () => {
    const { ping, dead, heartbeat } = started();
    heartbeat.stop();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 5);
    expect(ping).toHaveBeenCalledTimes(1);
    expect(dead).not.toHaveBeenCalled();
  });
});
