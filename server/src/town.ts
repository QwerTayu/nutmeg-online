import { DurableObject } from "cloudflare:workers";
import {
  type MemberId,
  type Presence,
  type ServerMessage,
  TOWN_BOUNDS,
  WALK_SPEED,
  parseClientMessage,
  standingAt,
  validateMove,
} from "@nutmeg/shared";
import type { Env } from "./env";

const MAX_NAME_LENGTH = 20;
const CLOSE_NO_STATUS = 1005;
const CLOSE_ABNORMAL = 1006;

export class Town extends DurableObject<Env> {
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected a WebSocket upgrade", { status: 426 });
    }
    // PoC の仮の本人: 打った名前と、つなぐたびに作る ID。段階 1 で GitHub のログインに置き換える。
    const name = parseDisplayName(new URL(request.url).searchParams.get("name"));
    if (name === null) return new Response("name is required", { status: 400 });

    const now = Date.now();
    const presence: Presence = {
      memberId: crypto.randomUUID() as MemberId,
      name,
      motion: standingAt(randomTile(), now),
    };
    const pair = new WebSocketPair();
    const socket = pair[1];
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment(presence);

    const snapshot: ServerMessage = { t: "snapshot", you: presence.memberId, members: this.presences(), serverNow: now };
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
        const now = Date.now();
        if (!validateMove({ current: me.motion, path: message.path, now, bounds: TOWN_BOUNDS }).ok) return;
        const motion = { path: message.path, startedAt: now, speed: WALK_SPEED };
        ws.serializeAttachment({ ...me, motion } satisfies Presence);
        this.broadcast({ t: "moved", memberId: me.memberId, motion });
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
    if (code === CLOSE_ABNORMAL) return;
    if (code === CLOSE_NO_STATUS) ws.close();
    else ws.close(code, reason);
  }

  override webSocketError(ws: WebSocket): void {
    this.leave(ws);
  }

  private leave(ws: WebSocket): void {
    const me: Presence = ws.deserializeAttachment();
    this.broadcast({ t: "left", memberId: me.memberId });
  }

  private openSockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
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

function randomTile() {
  return {
    x: Math.floor(Math.random() * TOWN_BOUNDS.width),
    y: Math.floor(Math.random() * TOWN_BOUNDS.height),
  };
}
