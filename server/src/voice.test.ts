import { VoiceUsage } from "./voice-usage";
import { expect, it, vi } from "vitest";
import { TOWN, OUTDOOR, standingAt, volume, type Presence, type MemberId } from "@nutmeg/shared";
import { Voice } from "./voice";
import type { Env } from "./env";
function memory() {
  const data = new Map<string, number>();
  return { get: data.get.bind(data), put: vi.fn(data.set.bind(data)) } as unknown as SyncKvStorage;
}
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
    memory(),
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

it("本物の SFU と同じく、セッションは本文なしで作る", async () => {
  const a = { send: vi.fn() } as unknown as WebSocket;
  const voice = new Voice(
    { REALTIME_APP_ID: "example", REALTIME_APP_TOKEN: "dummy" } as Env,
    () => new Map([[a, person(0)]]),
    () => TOWN,
    memory(),
  );
  const api = vi.fn(async (_url: string, init: RequestInit) =>
    init.body === undefined ? Response.json({ sessionId: "s", tracks: [{ mid: "0" }] }) : new Response(null, { status: 400 }),
  );
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) =>
    url.endsWith("/sessions/new") ? api(url, init) : Response.json({ tracks: [{ mid: "0" }] }),
  ));
  try {
    await voice.request(a, { action: "publish", sdp: "offer" });
    expect(api).toHaveBeenCalledTimes(1);
  } finally {
    voice.sync();
    vi.unstubAllGlobals();
  }
});

function setup(options: Partial<Env> = {}) {
  const sockets = Array.from({ length: 8 }, () => ({ send: vi.fn() }) as unknown as WebSocket);
  const people = new Map(sockets.map(ws => [ws, person(0)]));
  const env = { REALTIME_APP_ID: "example", REALTIME_APP_TOKEN: "dummy", ...options } as Env;
  const storage = memory();
  const voice = new Voice(env, () => people, () => TOWN, storage);
  let id = 0;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ sessionId: String(++id), tracks: [{ mid: "0" }] })));
  const publish = (ws: WebSocket) => voice.request(ws, { action: "publish", sdp: "offer" });
  const listen = (source: string) => voice.request(sockets[0]!, { action: "listen", source });
  return { storage, sockets, voice, publish, listen };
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

it("鍵があっても無効なら状態を送らず配信を断る", async () => {
  try {
    const { sockets, voice, publish } = setup({ VOICE_ENABLED: "false" });
    voice.sync();
    expect(sockets[0]!.send).not.toHaveBeenCalled();
    await expect(publish(sockets[0]!)).rejects.toThrow();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("配信は数えず、受信の合計が上限に達したら全て閉じ、UTCの翌月に戻す", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-31T23:59:56Z"));
  try {
    const { sockets, storage, voice, publish, listen } = setup({ VOICE_MONTHLY_GB: "0.000005" });
    const source = (await publish(sockets[1]!)).id!;
    vi.advanceTimersByTime(2000);
    await listen(source);
    vi.advanceTimersByTime(1000);
    expect(storage.get("voice:2026-12")).toBe(5000);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/close"))).toHaveLength(2);
    expect(sockets[0]!.send).toHaveBeenLastCalledWith(JSON.stringify({ t: "voice", speakers: [], stopped: true, resetAt: Date.UTC(2027, 0) }));
    await expect(publish(sockets[1]!)).rejects.toThrow();
    await expect(listen(source)).rejects.toThrow();
    vi.advanceTimersByTime(1000);
    await voice.request(sockets[0]!, { action: "status" });
    expect(sockets[0]!.send).toHaveBeenLastCalledWith(JSON.stringify({ t: "voice", speakers: [], stopped: false }));
    await publish(sockets[1]!);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("2本分を1分で保存し、月をまたぐ時間を分けて閉じたときに残す", () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-31T23:58:59Z"));
  try {
    const storage = memory();
    const usage = new VoiceUsage(storage);
    for (let i = 0; i < 60; i++) {
      vi.advanceTimersByTime(1000);
      usage.tick(2);
    }
    expect(storage.put).toHaveBeenCalledTimes(1);
    expect(storage.get("voice:2026-12")).toBe(600000);
    vi.advanceTimersByTime(2000);
    usage.tick(2, true);
    expect(storage.get("voice:2026-12")).toBe(610000);
    expect(storage.get("voice:2027-01")).toBe(10000);
    expect(new VoiceUsage(storage, "0.000009").stopped).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
