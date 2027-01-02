import { Voice } from "./voice";
import { notify } from "./push";
import { storedWorkshops } from "./stored-workshops";
import { DurableObject } from "cloudflare:workers";
import {
  CLOSE_REPLACED,
  CLOSE_STALE,
  type CountedActivity,
  type Grew,
  type MemberId,
  NEWS_KEPT,
  type NewsItem,
  PING,
  PONG,
  type LookCode,
  type Presence,
  STALE_SWEEP_MS,
  type ServerMessage,
  type Spot,
  type Tile,
  TOWN,
  type TalkLog,
  type Voyage,
  admitTalk,
  facilityAt,
  workshopAt, withBuildings, type Workshop,
  type Guild,
  growTown,
  parseClientMessage,
  mapOf, restingSpot, standingAt,
  receivedWalk,
} from "@nutmeg/shared";
import { type StoredSpot, arrivalOf, clearRoute, savesSpot } from "./arrival";
import { BOT_TICK_MS, type Bot, advance, arrive, botTiles, botCount } from "./bots";
import type { Env } from "./env";
import { sessionOf } from "./session";
import { isStale } from "./stale";
import { VisitLog } from "./visit-log";
import { memberSettings } from "./visits";
import { board } from "./voyage";

// 町の alarm と最後の人が出たあとの知らせを、手元の check:bots だけで確かめる。
const probe = process.env.NODE_ENV === "development" ? devProbe() : undefined;
function devProbe() {
  return {
    matches: (request: Request) => new URL(request.url).search === "?check-bots",
    async read(storage: DurableObjectStorage, bots: number): Promise<Response> {
      return Response.json({
        left: storage.kv.get("botLeft"), alarm: await storage.getAlarm(), bots,
        positions: storage.sql.exec("SELECT member_id FROM positions").toArray(),
      });
    },
    reset({ kv }: DurableObjectStorage) {
      kv.put("botLeft", []);
    },
    record({ kv }: DurableObjectStorage, message: ServerMessage) {
      if (message.t === "left" && message.memberId.startsWith("bot:")) {
        kv.put("botLeft", [...(kv.get<string[]>("botLeft") ?? []), message.memberId]);
      }
    },
  };
}

const CLOSE_NO_STATUS = 1005;
const CLOSE_ABNORMAL = 1006;

// socket ごとに持つもの。Durable Object が眠っても消えないよう、socket の attachment に入れる。
type Attachment = {
  readonly lastMoveAt?: number;
  readonly presence: Presence;
  // 最後に位置を保存した時刻と、そのあとに変わった、まだ保存していない行き先（savesSpot）。
  readonly savedAt?: number | undefined;
  readonly unsaved?: Spot | undefined;
  // つないだ時刻。まだ ping を受けていない socket が黙って死んだかを、ここから数える。
  readonly acceptedAt: number;
  // 連投の上限を数える、受け付けた吹き出しとスタンプの時刻。保存しない。
  readonly talk: TalkLog;
  readonly clockCount?: number;
};

export class Town extends DurableObject<Env> {
  private voice = new Voice(this.env, () => new Map(this.openSockets().map(ws => [ws, (ws.deserializeAttachment() as Attachment).presence])), () => this.layout, this.ctx.storage.kv);
  private readonly visits: VisitLog;
  // 港の船の、いちばん新しい航海。5 秒ほどで終わるので保存しない。眠って忘れても、船は港に泊まっていることになるだけ。
  private voyage: Voyage | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.visits = new VisitLog(ctx.storage);
    // メンバーごとに、最後に受け付けた道を歩き終えるところ（扉なら、扉の向こう）と、そのときの地図の配置の版。つなぎ直したときに、そこに立たせる。
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS positions (member_id TEXT PRIMARY KEY, layout INTEGER NOT NULL, map TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL)",
    );
    // 段階 6 までの、40×30 の町のマス。港町には合わないので捨て、全員が船で着き直す。
    ctx.storage.sql.exec("DROP TABLE IF EXISTS last_tile");
    // 広場は plaza、工房は区画ごとに資源を積む。
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS facility (place TEXT PRIMARY KEY, built INTEGER NOT NULL)");
    this.stage = facilityAt(this.built()).stage;
    this.layout = withBuildings(TOWN, this.stage, storedWorkshops(ctx.storage.kv.get<Workshop[]>("workshops")));
    // 段階 4 の初めは、D1 の行の番号で活動を覚えていた。番号は振り直されうるので、その表は捨てる（本番には出していない）。
    ctx.storage.sql.exec("DROP TABLE IF EXISTS news");
    ctx.storage.sql.exec("DROP TABLE IF EXISTS counted_activity");
    // 最近の速報。NEWS_KEPT 件より古いものは消す。id は町が振る番号。
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS town_news (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, text TEXT NOT NULL)",
    );
    // 町に積んだ活動の鍵（配達の ID と何件目か）。Worker が同じ活動を 2 回渡しても（GitHub の送り直し）、1 回だけ積む。速報と違い、消さない。
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS counted_delivery (key TEXT PRIMARY KEY)");
    // 画面の生存確認の ping には、ランタイムが pong を返す。眠っている Durable Object を起こさず、webSocketMessage も呼ばない。
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    // 段が戻ったまま作り直されたときに、つないだまま鐘楼の中にいる人を外へ出す。
    this.updateBuildings(storedWorkshops(ctx.storage.kv.get<Workshop[]>("workshops")));
  }

  // 接続ごとに、D1 の返事を待つ間に届いた着替えを覚える。同じ人が同時につなぐこともある。
  private joining = new Set<{ memberId: MemberId; look?: LookCode }>();

  dress(memberId: MemberId, look: LookCode): void {
    for (const pending of this.joining) if (pending.memberId === memberId) pending.look = look;
    const sockets = this.openSockets(memberId);
    for (const ws of sockets) {
      const me: Attachment = ws.deserializeAttachment();
      ws.serializeAttachment({ ...me, presence: { ...me.presence, look } } satisfies Attachment);
    }
    if (sockets.length) this.broadcast({ t: "dressed", memberId, look });
  }

  private async joinSettings(memberId: MemberId) {
    const pending: { memberId: MemberId; look?: LookCode } = { memberId };
    this.joining.add(pending);
    try {
      const [guilds, { record, look }] = await Promise.all([this.guilds(), memberSettings(this.env.DB, memberId)]);
      return { guilds, record, look: pending.look ?? look };
    } finally {
      this.joining.delete(pending);
    }
  }

  override async fetch(request: Request): Promise<Response> {
    if (probe?.matches(request)) return probe.read(this.ctx.storage, this.bots().length);
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected a WebSocket upgrade", { status: 426 });
    }
    // 本人の ID と名前は、Worker が取り次いだリクエストの、署名したログインの Cookie から読む。
    const now = Date.now();
    const session = await sessionOf(request, this.env.SESSION_SECRET, now);
    if (session === null) return new Response("login required", { status: 401 });
    const { memberId, name } = session;
    const { guilds, record, look } = await this.joinSettings(memberId);

    // 同じ人の古い socket は閉じる（画面を消したスマホの、まだ切れたと分からない socket など）。ほかの人には left を流さず、joined で置き換える。
    const previous = this.openSockets(memberId);
    for (const old of previous) {
      this.saveRest(old);
      old.close(CLOSE_REPLACED, "replaced");
    }

    // 保存したところに立てなければ、船で船着場に着かせ、そのマスで書き直す。
    const workshops = this.workshops(guilds);
    this.updateBuildings(workshops);
    const { spot, byShip } = arrivalOf(this.layout, this.storedSpot(memberId));
    this.storeSpot(memberId, spot);
    const presence: Presence = { memberId, name, ...(look && { look }), map: spot.map, motion: standingAt(spot.tile, now) };
    const pair = new WebSocketPair();
    const socket = pair[1];
    this.ctx.acceptWebSocket(socket, [memberId]);
    socket.serializeAttachment({ presence, savedAt: now, acceptedAt: now, talk: [] } satisfies Attachment);
    if (record !== null) this.visits.enter(memberId, name, record, now);
    // now は D1 を読む前の時刻なので、船が出る時刻には使わない。
    const boarded = byShip ? board(this.voyage, memberId, Date.now()) : null;
    this.voyage = boarded ?? this.voyage;
    const aboard = boarded === null ? {} : { voyage: boarded };

    const bots = this.updateBots(Date.now(), socket);
    const snapshot: ServerMessage = {
      t: "snapshot",
      you: memberId,
      members: [...this.presences(), ...bots.map(bot => bot.presence)],
      // now は D1 を読む前の時刻。読むのが遅い（起きたばかりの町など）と古くなり、画面の時計が遅れるので、送る時刻を渡す。
      serverNow: Date.now(),
      facility: facilityAt(this.built()),
      workshops,
      news: this.recentNews(),
      byShip,
      ...aboard,
    };
    socket.send(JSON.stringify(snapshot));
    this.voice.sync();
    this.broadcast({ t: "joined", presence, ...aboard }, socket);
    if (!previous.length) {
      const here = new Set<string>(this.presences().map(p => p.memberId));
      this.ctx.waitUntil(notify(this.env, this.ctx.storage.kv, memberId, name, here, now));
    }
    if (await this.ctx.storage.getAlarm() === null) await this.schedule(bots, Date.now());
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void {
    const message = parseClientMessage(raw);
    if (message === null) return;
    const me: Attachment = ws.deserializeAttachment();
    const { memberId } = me.presence;
    const now = Date.now();
    switch (message.t) {
      case "voice": {
        const reply = (data: object) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "voice", seq: message.seq, ...data }));
        };
        this.ctx.waitUntil(this.voice.request(ws, message.request).then(reply, () => reply({ error: true })));
        return;
      }
      case "clock": {
        // 町につないだときの 5 回だけ答える。吹き出しの回数には含めない。
        const count = me.clockCount ?? 0;
        if (count >= 5) return;
        ws.serializeAttachment({ ...me, clockCount: count + 1 } satisfies Attachment);
        ws.send(JSON.stringify({ ...message, serverNow: now } satisfies ServerMessage));
        return;
      }
      case "move": {
        const reply = message.decidedAt === undefined ? {} : { decidedAt: message.decidedAt };
        const { at, walked } = receivedWalk(this.layout, me.presence, message, now, me.lastMoveAt);
        if (!walked.ok) {
          if (message.decidedAt !== undefined) {
            const { map, motion } = me.presence;
            ws.send(JSON.stringify({ t: "moved", memberId, map, motion, ...reply } satisfies ServerMessage));
          }
          return;
        }
        const { map, motion } = walked.placed;
        const save = savesSpot(message.path, me.savedAt, now);
        ws.serializeAttachment({
          ...me, lastMoveAt: at, presence: { ...me.presence, map, motion }, savedAt: save ? now : me.savedAt, unsaved: save ? undefined : walked.rest,
        } satisfies Attachment);
        if (save) this.storeSpot(memberId, walked.rest);
        this.broadcast({ t: "moved", memberId, map, motion, ...reply });
        return;
      }
      // 吹き出しとスタンプは、話した人も含めた全員に流し、保存しない。連投の上限を超えた分は、黙って捨てる。
      case "say":
      case "stamp": {
        const talk = admitTalk(me.talk, now);
        if (talk === null) return;
        ws.serializeAttachment({ ...me, talk } satisfies Attachment);
        this.broadcast(
          message.t === "say"
            ? { t: "said", memberId, text: message.text, voice: message.voice ?? "mio", at: now }
            : { t: "stamped", memberId, stampId: message.id, at: now },
        );
        return;
      }
      case "history":
        ws.send(JSON.stringify({ t: "history", visitors: this.visits.visitors(now) } satisfies ServerMessage));
        return;
    }
  }

  // 町に来た時刻を記録するかが切り替わった（Worker から RPC で呼ぶ）。切ったら、その人の記録を消す。
  // 入れたら、町にいればそのときから記録する。
  recordVisits(memberId: MemberId, record: boolean): void {
    if (!record) {
      this.visits.forget(memberId);
      return;
    }
    const [here] = this.openSockets(memberId);
    if (here !== undefined) this.visits.enter(memberId, (here.deserializeAttachment() as Attachment).presence.name, true, Date.now());
  }

  // Worker が D1 に書いた活動を、広場の設備に積み、育つたびに全員に grew を流す（Worker から RPC で呼ぶ）。
  // 前に積んだ活動（counted_delivery にあるもの）は積まないので、GitHub が同じ配達を送り直しても、町は 1 回だけ育つ。
  async grow(activities: readonly CountedActivity[]): Promise<void> {
    const guilds = await this.guilds();
    const { sql } = this.ctx.storage;
    const grew = this.ctx.storage.transactionSync(() => {
      const keys = activities.map((activity) => activity.key);
      const counted = sql
        .exec<{ key: string }>(`SELECT key FROM counted_delivery WHERE key IN (${keys.map(() => "?").join(", ")})`, ...keys)
        .toArray();
      const result = growTown(this.built(), activities, new Set(counted.map((row) => row.key)), Date.now());
      const grew: Grew[] = [];
      for (const { key, facility, news, headline } of result.grew) {
        sql.exec("INSERT INTO counted_delivery (key) VALUES (?)", key);
        const activity = activities.find(a => a.key === key)!;
        const shop = this.workshops(guilds).find(g => g.plot === activity.plot && g.kind === "PJ");
        let extra = "";
        if (shop) {
          const next = workshopAt(shop, shop.built + activity.amount);
          sql.exec("INSERT OR REPLACE INTO facility (place, built) VALUES (?, ?)", "shop:" + shop.plot, next.built);
          if (next.stage > shop.stage) extra = `。${shop.name}の工房が ${next.stage} 段になった`;
        }
        const text = news.text + extra;
        const [row] = sql
          .exec<{ id: number }>("INSERT INTO town_news (at, text) VALUES (?, ?) RETURNING id", news.at, text)
          .toArray();
        if (row === undefined) throw new Error("town_news に書けない");
        grew.push({ facility, workshops: this.workshops(guilds), news: { id: row.id, ...news, text }, headline: headline || !!extra });
      }
      sql.exec(
        "INSERT INTO facility (place, built) VALUES ('plaza', ?) ON CONFLICT (place) DO UPDATE SET built = excluded.built",
        result.built,
      );
      sql.exec(
        "DELETE FROM town_news WHERE id NOT IN (SELECT id FROM town_news ORDER BY id DESC LIMIT ?)",
        NEWS_KEPT,
      );
      return grew;
    });
    const last = grew.at(-1);
    this.updateBuildings(last?.workshops ?? this.workshops(guilds));
    for (const step of grew) this.broadcast({ t: "grew", ...step });
  }

  // 町が眠ったあとも、最初の移動を同期的に確かめられるようにする。
  private layout: typeof TOWN;
  private stage: number;

  private updateBuildings(shops: Workshop[]) {
    const before = this.layout;
    const previous = storedWorkshops(this.ctx.storage.kv.get<Workshop[]>("workshops"));
    const stage = facilityAt(this.built()).stage;
    const changed = JSON.stringify(previous) !== JSON.stringify(shops);
    if (changed || stage !== this.stage) {
      this.stage = stage;
      this.layout = withBuildings(TOWN, stage, shops);
    }
    if (changed) {
      this.ctx.storage.kv.put("workshops", shops);
      this.broadcast({ t: "workshops", workshops: shops });
    }
    const built = mapOf(this.layout, TOWN.spawn.map).lots.filter(l =>
      l.built && l.name.startsWith("工房 ") && !previous.some(s => l.name === `工房 ${s.plot}`));
    const now = Date.now();
    const move = (person: Presence) => {
      const next = clearRoute(before, this.layout, built, person, now);
      if (next !== person) {
        const { memberId, map, motion } = next;
        this.broadcast({ t: "moved", memberId, map, motion });
      }
      return next;
    };
    for (const ws of this.openSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment;
      const presence = move(attachment.presence);
      const { map, motion } = presence;
      const end = { map, tile: motion.path.at(-1) ?? motion.path[0] };
      // 動かさなかった人でも、なくなった建物の扉へ歩いている途中なら、行き先の中をもう保存している。外の行き先で書き直す。
      if (presence === attachment.presence && this.layout.maps.has(restingSpot(before, end).map)) continue;
      ws.serializeAttachment({ ...attachment, presence, unsaved: undefined } satisfies Attachment);
      this.storeSpot(presence.memberId, restingSpot(this.layout, end));
    }
    const bots = this.bots();
    const moved = bots.map(bot => ({ ...bot, presence: move(bot.presence) }));
    if (moved.some(({ presence }, i) => presence !== bots[i]!.presence)) this.ctx.storage.kv.put("bots", moved);
  }

  private async guilds() {
    return (await this.env.DB.prepare("SELECT plot, name, kind, color, members FROM guilds ORDER BY plot").all<Guild>()).results;
  }

  private workshops(guilds: Guild[]) {
    const totals = new Map(this.ctx.storage.sql.exec<{place: string; built: number}>(
      "SELECT place, built FROM facility"
    ).toArray().map(row => [row.place, row.built]));
    return guilds.map(g => workshopAt(g, totals.get("shop:" + g.plot) ?? 0));
  }

  override webSocketClose(ws: WebSocket, code: number, reason: string): void {
    this.leave(ws);
    // ローカルの wrangler dev では Close への返事が自動で出ないので、自分で返す（1006 は返す Close がない）。
    // こちらから閉じた socket（置き換えたとき）は、ここに来たときにはもう閉じていて、close() は何もしない（測った）。
    if (code === CLOSE_ABNORMAL) return;
    if (code === CLOSE_NO_STATUS) ws.close();
    else ws.close(code, reason);
  }

  override webSocketError(ws: WebSocket): void {
    this.leave(ws);
  }

  // 見回り。最後の ping（まだなければ、つないだ時刻）から STALE_AFTER_MS たった socket を閉じ、ほかの人に left を流す。
  // 閉じた socket の画面が生きていて Close に返事をすると、webSocketClose からもう 1 回 left が流れる。画面は、いない人の left を気にしない。
  override async alarm(): Promise<void> {
    const now = Date.now();
    const sweep = this.ctx.storage.kv.get<number>("sweep") ?? now;
    if (now >= sweep) {
      this.sweep(now);
      this.ctx.storage.kv.delete("sweep");
    }
    // 歩いて着いたまま動かない人の位置も残す。版を入れ替えると、町を出たことにならずに Durable Object が作り直されることがある。
    for (const ws of this.openSockets()) this.saveRest(ws);
    await this.schedule(this.updateBots(now), now);
  }

  private sweep(now: number): void {
    for (const ws of this.openSockets()) {
      const { acceptedAt }: Attachment = ws.deserializeAttachment();
      const lastPingAt = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? null;
      if (!isStale({ acceptedAt, lastPingAt, now })) continue;
      ws.close(CLOSE_STALE, "stale");
      this.leave(ws);
    }
    this.visits.closeStrays(new Set(this.presences().map((presence) => presence.memberId)), now);
  }

  private bots(): Bot[] {
    return this.ctx.storage.kv.get<Bot[]>("bots") ?? [];
  }

  private updateBots(now: number, joining?: WebSocket, empty = false): Bot[] {
    // wrangler.jsonc の数値は本番用。手元は .dev.vars で指定した文字列だけを使う。
    const setting = this.env.TOWN_BOTS;
    const localDefault = process.env.NODE_ENV === "development" && typeof setting === "number";
    const count = !empty && !localDefault && this.openSockets().length ? botCount(setting) : 0;
    const previous = this.bots();
    if (!count && !previous.length) return [];
    let bots: Bot[];
    if (previous.length !== count) {
      probe?.reset(this.ctx.storage);
      for (const { presence } of previous) this.broadcast({ t: "left", memberId: presence.memberId }, joining);
      const kv = this.ctx.storage.kv;
      if (previous.length) kv.put("botTiles", botTiles(previous, now));
      bots = count ? arrive(count, now, Math.random, kv.get<Tile[]>("botTiles"), this.layout) : [];
      for (const { presence } of bots) this.broadcast({ t: "joined", presence }, joining);
    } else {
      if (joining) return previous;
      bots = previous.map(bot => {
        const result = advance(bot, now, Math.random, this.layout);
        for (const message of result.messages) this.broadcast(message, joining);
        return result.bot;
      });
    }
    if (bots.length) this.ctx.storage.kv.put("bots", bots);
    else this.ctx.storage.kv.delete("bots");
    return bots;
  }

  private async schedule(bots: Bot[], now: number): Promise<void> {
    const { storage } = this.ctx;
    if (!this.openSockets().length) {
      storage.kv.delete("sweep");
      await storage.deleteAlarm();
      return;
    }
    const scheduled = storage.kv.get<number>("sweep");
    const sweep = scheduled ?? now + STALE_SWEEP_MS;
    if (scheduled === undefined) storage.kv.put("sweep", sweep);
    await storage.setAlarm(bots.length ? now + BOT_TICK_MS : sweep);
  }

  private leave(ws: WebSocket): void {
    const { memberId } = (ws.deserializeAttachment() as Attachment).presence;
    // 同じ人がほかの socket でつなぎ直していれば、まだ町にいる。
    if (this.openSockets(memberId).some((other) => other !== ws)) return;
    this.saveRest(ws);
    this.visits.leave(memberId, Date.now());
    this.broadcast({ t: "left", memberId });
    if (!this.openSockets().some(other => other !== ws)) {
      this.visits.closeStrays(new Set(), Date.now());
      this.updateBots(Date.now(), undefined, true);
      this.ctx.storage.kv.delete("sweep");
      void this.ctx.storage.deleteAlarm();
    }
  }

  private storedSpot(memberId: MemberId): StoredSpot | null {
    const [row] = this.ctx.storage.sql
      .exec<StoredSpot>("SELECT layout, map, x, y FROM positions WHERE member_id = ?", memberId)
      .toArray();
    return row ?? null;
  }

  // まだ保存していない行き先があれば、保存する。2 回呼んでもよい。
  private saveRest(ws: WebSocket): void {
    const { unsaved, ...me } = ws.deserializeAttachment() as Attachment;
    if (unsaved === undefined) return;
    ws.serializeAttachment({ ...me, savedAt: Date.now() } satisfies Attachment);
    this.storeSpot(me.presence.memberId, unsaved);
  }

  private storeSpot(memberId: MemberId, { map, tile }: Spot): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO positions (member_id, layout, map, x, y) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (member_id) DO UPDATE SET layout = excluded.layout, map = excluded.map, x = excluded.x, y = excluded.y`,
      memberId,
      TOWN.layout,
      map,
      tile.x,
      tile.y,
    );
  }

  private built(): number {
    const [row] = this.ctx.storage.sql.exec<{ built: number }>("SELECT built FROM facility WHERE place = 'plaza'").toArray();
    return row?.built ?? 0;
  }

  // 最近の速報を、古い順に。
  private recentNews(): NewsItem[] {
    return this.ctx.storage.sql
      .exec<NewsItem>("SELECT id, at, text FROM town_news ORDER BY id DESC LIMIT ?", NEWS_KEPT)
      .toArray()
      .reverse()
      .map((row) => ({ id: row.id, at: row.at, text: row.text }));
  }

  private openSockets(memberId?: MemberId): WebSocket[] {
    return this.ctx.getWebSockets(memberId).filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private presences(): Presence[] {
    return this.openSockets().map((ws) => (ws.deserializeAttachment() as Attachment).presence);
  }

  private broadcast(message: ServerMessage, except?: WebSocket): void {
    probe?.record(this.ctx.storage, message);
    const data = JSON.stringify(message);
    for (const ws of this.openSockets()) if (ws !== except) ws.send(data);
  }
}
