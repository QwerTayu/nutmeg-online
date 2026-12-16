import { DurableObject } from "cloudflare:workers";
import {
  CLOSE_REPLACED,
  type MemberId,
  type Presence,
  type ServerMessage,
  TOWN_BOUNDS,
  type Tile,
  parseClientMessage,
  parseMemberId,
  rerouteMove,
  standingAt,
} from "@nutmeg/shared";
import type { Env } from "./env";

const MAX_NAME_LENGTH = 20;
const CLOSE_NO_STATUS = 1005;
const CLOSE_ABNORMAL = 1006;

export class Town extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // メンバーごとに、最後に受け付けた道の行き先のマス。つなぎ直したときに、そこに立たせる。
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS last_tile (member_id TEXT PRIMARY KEY, x INTEGER NOT NULL, y INTEGER NOT NULL)",
    );
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected a WebSocket upgrade", { status: 426 });
    }
    // PoC の仮の本人: ブラウザが作って保つ ID と、打った名前。段階 1 で GitHub のログインに置き換える。
    const params = new URL(request.url).searchParams;
    const memberId = parseMemberId(params.get("id"));
    if (memberId === null) return new Response("id must be a UUID", { status: 400 });
    const name = parseDisplayName(params.get("name"));
    if (name === null) return new Response("name is required", { status: 400 });

    // 同じ人の古い socket は閉じる（画面を消したスマホの、まだ切れたと分からない socket など）。ほかの人には left を流さず、joined で置き換える。
    for (const old of this.openSockets(memberId)) old.close(CLOSE_REPLACED, "replaced");

    const now = Date.now();
    const tile = this.storedTile(memberId) ?? randomTile();
    this.storeTile(memberId, tile);
    const presence: Presence = { memberId, name, motion: standingAt(tile, now) };
    const pair = new WebSocketPair();
    const socket = pair[1];
    this.ctx.acceptWebSocket(socket, [memberId]);
    socket.serializeAttachment(presence);

    const snapshot: ServerMessage = { t: "snapshot", you: memberId, members: this.presences(), serverNow: now };
    socket.send(JSON.stringify(snapshot));
    this.broadcast({ t: "joined", presence }, socket);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void {
    const message = parseClientMessage(raw);
    if (message === null) return;
    switch (message.t) {
      case "move": {
        const me: Presence = ws.deserializeAttachment();
        const rerouted = rerouteMove({ current: me.motion, path: message.path, now: Date.now(), bounds: TOWN_BOUNDS });
        if (!rerouted.ok) return;
        ws.serializeAttachment({ ...me, motion: rerouted.motion } satisfies Presence);
        const { path } = rerouted.motion;
        this.storeTile(me.memberId, path.at(-1) ?? path[0]);
        this.broadcast({ t: "moved", memberId: me.memberId, motion: rerouted.motion });
        return;
      }
      case "say":
      case "stamp":
        return;
    }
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

  private leave(ws: WebSocket): void {
    const me: Presence = ws.deserializeAttachment();
    // 同じ人がほかの socket でつなぎ直していれば、まだ町にいる。
    if (this.openSockets(me.memberId).some((other) => other !== ws)) return;
    this.broadcast({ t: "left", memberId: me.memberId });
  }

  private storedTile(memberId: MemberId): Tile | null {
    const [row] = this.ctx.storage.sql
      .exec<{ x: number; y: number }>("SELECT x, y FROM last_tile WHERE member_id = ?", memberId)
      .toArray();
    return row ? { x: row.x, y: row.y } : null;
  }

  private storeTile(memberId: MemberId, tile: Tile): void {
    this.ctx.storage.sql.exec(
      "INSERT INTO last_tile (member_id, x, y) VALUES (?, ?, ?) ON CONFLICT (member_id) DO UPDATE SET x = excluded.x, y = excluded.y",
      memberId,
      tile.x,
      tile.y,
    );
  }

  private openSockets(memberId?: MemberId): WebSocket[] {
    return this.ctx.getWebSockets(memberId).filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private presences(): Presence[] {
    return this.openSockets().map((ws) => ws.deserializeAttachment());
  }

  private broadcast(message: ServerMessage, except?: WebSocket): void {
    const data = JSON.stringify(message);
    for (const ws of this.openSockets()) if (ws !== except) ws.send(data);
  }
}

function parseDisplayName(raw: string | null): string | null {
  const name = raw?.trim();
  if (!name || [...name].length > MAX_NAME_LENGTH) return null;
  return name;
}

function randomTile(): Tile {
  return {
    x: Math.floor(Math.random() * TOWN_BOUNDS.width),
    y: Math.floor(Math.random() * TOWN_BOUNDS.height),
  };
}
