import { expect, it, vi } from "vitest";
import { TOWN, OUTDOOR, standingAt, volume, type Presence, type MemberId } from "@nutmeg/shared";
import { Voice } from "./voice";
import type { Env } from "./env";
function person(x: number, y = 0, map = OUTDOOR.id): Presence {
  return { map, motion: standingAt({ x, y }, 0), memberId: String(x) as MemberId, name: "旅人" };
}
it("直線で3マスまで聞こえる", () => {
  const gain = (x: number, y = 0) => volume(TOWN, person(0), person(x, y), 1);
  expect(gain(0)).toBe(1);
  expect(gain(3)).toBeCloseTo(0.3);
  expect(gain(2, 2)).toBeGreaterThan(0.3);
  expect(gain(3, 1)).toBe(0);
});
it("遠い人、別の地図、他人のセッションは SFU を呼ぶ前に断る", async () => {
  const a = { send: vi.fn() } as unknown as WebSocket,
    b = { send: vi.fn() } as unknown as WebSocket;
  const people = new Map([
    [a, person(0)],
    [b, person(4)],
  ]);
  const voice = new Voice(
    { REALTIME_APP_ID: "example", REALTIME_APP_TOKEN: "dummy" } as Env,
    () => people,
    () => TOWN,
  );
  const api = vi.fn(async () => Response.json({ sessionId: "s", tracks: [{ mid: "0" }] }));
  vi.stubGlobal("fetch", api);
  try {
    await voice.request(a, { action: "publish", sdp: "offer" });
    const listen = () => voice.request(b, { action: "listen", source: "s" });
    await expect(listen()).rejects.toThrow();
    people.set(b, person(1, 0, OUTDOOR.doors[0]!.to.map));
    await expect(listen()).rejects.toThrow();
    await expect(voice.request(b, { action: "close", id: "s" })).rejects.toThrow();
    await expect(voice.request(b, { action: "answer", id: "s", sdp: "answer" })).rejects.toThrow();
    expect(api).toHaveBeenCalledTimes(2);
    people.set(b, person(1));
    api.mockResolvedValueOnce(Response.json({ sessionId: "listener" }));
    await listen();
    await expect(voice.request(a, { action: "answer", id: "listener", sdp: "answer" })).rejects.toThrow();
    await expect(voice.request(a, { action: "close", id: "listener" })).rejects.toThrow();
    expect(api).toHaveBeenCalledTimes(4);
    people.set(b, person(4));
    voice.sync();
    expect(api).toHaveBeenLastCalledWith(
      expect.stringContaining("/listener/tracks/close"), expect.objectContaining({ method: "PUT" }),
    );
  } finally {
    people.clear();
    voice.sync();
    vi.unstubAllGlobals();
  }
});

function setup(options: Partial<Env> = {}) {
  const sockets = Array.from({ length: 8 }, () => ({ send: vi.fn() }) as unknown as WebSocket);
  const people = new Map(sockets.map(ws => [ws, person(0)]));
  const env = { REALTIME_APP_ID: "example", REALTIME_APP_TOKEN: "dummy", ...options } as Env;
  const voice = new Voice(env, () => people, () => TOWN);
  let id = 0;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ sessionId: String(++id), tracks: [{ mid: "0" }] })));
  const publish = (ws: WebSocket) => voice.request(ws, { action: "publish", sdp: "offer" });
  const listen = (source: string) => voice.request(sockets[0]!, { action: "listen", source });
  return { sockets, voice, publish, listen };
}
it("接続中も含めて7本目の受信を断る", async () => {
  vi.useFakeTimers();
  try {
    const { sockets, publish, listen } = setup();
    const sources = await Promise.all(sockets.slice(1).map(publish));
    const results = await Promise.allSettled(sources.map(s => listen(s.id!)));
    expect(results.map(r => r.status)).toEqual([...Array(6).fill("fulfilled"), "rejected"]);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
