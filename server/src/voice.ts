import { VoiceUsage } from "./voice-usage";
import { MAX_LISTEN, volume, settle, type Presence, type Town, type Speaker } from "@nutmeg/shared";
import type { Env } from "./env";

type Link = { owner: WebSocket; source?: Link; mid?: string; id: string; ready: boolean };
type Result = {
  sessionId?: string;
  tracks?: { mid?: string; errorCode?: string }[];
  errorCode?: string;
  sessionDescription?: unknown;
};
export class Voice {
  private links = new Set<Link>();
  private sent = new Map<WebSocket, string>();
  private timer?: ReturnType<typeof setInterval>;
  private usage: VoiceUsage;
  constructor(
    private env: Env,
    private people: () => Map<WebSocket, Presence>,
    private layout: () => Town,
    storage: SyncKvStorage,
  ) {
    this.usage = new VoiceUsage(storage, env.VOICE_MONTHLY_GB);
  }
  private measure(closing = false) {
    this.usage.tick([...this.links].filter(l => l.source).length, closing);
  }
  get enabled() {
    return this.env.VOICE_ENABLED !== "false" && !!(this.env.REALTIME_APP_ID && this.env.REALTIME_APP_TOKEN);
  }
  private async call(path: string, body?: unknown, method = "POST") {
    const base = (process.env.NODE_ENV === "development" && this.env.REALTIME_API_BASE) || "https://rtc.live.cloudflare.com/v1";
    const res = await fetch(base + "/apps/" + this.env.REALTIME_APP_ID + "/sessions/" + path, {
      method,
      headers: { Authorization: "Bearer " + this.env.REALTIME_APP_TOKEN, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!res.ok) throw Error();
    const result = await res.json<Result>();
    if (result.errorCode || result.tracks?.some((t) => t.errorCode)) throw Error();
    return result;
  }
  private valid(link: Link, people = this.people()) {
    const a = people.get(link.owner),
      source = link.source,
      b = source && people.get(source.owner);
    return !!a && (!source || (!!b && source.ready && this.links.has(source) && volume(this.layout(), a, b, Date.now()) > 0));
  }
  sync() {
    if (!this.enabled) return;
    this.measure();
    const people = this.people(),
      now = Date.now();
    for (const link of this.links) if (this.usage.stopped || !this.valid(link, people)) this.close(link);
    for (const ws of this.sent.keys()) if (!people.has(ws)) this.sent.delete(ws);
    for (const [ws, p] of people) {
      const speakers: Speaker[] = [];
      for (const link of this.links) {
        const other = people.get(link.owner);
        if (other && !link.source && link.ready && settle(this.layout(), other, now).map === settle(this.layout(), p, now).map)
          speakers.push({ memberId: other.memberId, sessionId: link.id, trackName: "mic" });
      }
      const stopped = this.usage.stopped;
      const state = JSON.stringify({ t: "voice", speakers, stopped, resetAt: stopped ? this.usage.resetAt : undefined });
      if (this.sent.get(ws) !== state) {
        ws.send(state);
        this.sent.set(ws, state);
      }
    }
    if (!this.links.size && this.timer) {
      clearInterval(this.timer);
      delete this.timer;
    }
  }
  private close(link: Link) {
    if (link.source && this.links.has(link)) this.measure(true);
    this.links.delete(link);
    if (link.mid !== undefined) this.stop(link);
  }
  private stop(link: Link, attempt = 0) {
    void this.call(link.id + "/tracks/close", { tracks: [{ mid: link.mid }], force: true }, "PUT").catch(() => {
      if (attempt < 3) setTimeout(() => this.stop(link, attempt + 1), 1000);
    });
  }
  async request(ws: WebSocket, m: Record<string, unknown>) {
    if (!this.enabled) throw Error();
    if (m.action === "status") {
      this.sync();
      return {};
    }
    this.measure();
    if (this.usage.stopped) {
      this.sync();
      throw Error();
    }
    const own = [...this.links].find((l) => l.owner === ws && l.id === m.id);
    if (m.action === "close" && own) {
      this.close(own);
      this.sync();
      return {};
    }
    if (m.action === "answer" && own?.source && !own.ready && this.valid(own) && typeof m.sdp === "string") {
      await this.call(own.id + "/renegotiate", { sessionDescription: { type: "answer", sdp: m.sdp } }, "PUT");
      own.ready = true;
      return {};
    }
    const source = [...this.links].find((l) => !l.source && l.id === m.source && l.owner !== ws);
    const publish = m.action === "publish";
    if (publish ? typeof m.sdp !== "string" : m.action !== "listen" || !source) throw Error();
    const link: Link = { owner: ws, id: "", ready: false, ...(!publish && source ? { source } : {}) };
    if (!this.valid(link) || [...this.links].some((l) => l.owner === ws && l.source === link.source)) throw Error();
    if (link.source && [...this.links].filter((l) => l.owner === ws && l.source).length >= MAX_LISTEN) throw Error();
    this.links.add(link);
    this.timer ??= setInterval(() => this.sync(), 200);
    try {
      const { sessionId } = await this.call("new");
      if (!sessionId || !this.links.has(link) || !this.valid(link)) throw Error();
      link.id = sessionId;
      const result = await this.call(
        sessionId + "/tracks/new",
        publish
          ? { sessionDescription: { type: "offer", sdp: m.sdp }, tracks: [{ location: "local", mid: "0", trackName: "mic" }] }
          : { tracks: [{ location: "remote", sessionId: source!.id, trackName: "mic" }] },
      );
      const mid = result.tracks?.[0]?.mid;
      if (mid == null) throw Error();
      link.mid = mid;
      if (!this.links.has(link) || !this.valid(link)) throw Error();
      link.ready = publish;
      this.sync();
      return { id: sessionId, description: result.sessionDescription };
    } catch (e) {
      this.close(link);
      throw e;
    }
  }
}
