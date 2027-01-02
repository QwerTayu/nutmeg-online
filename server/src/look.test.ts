import { type MemberId, parseLook } from "@nutmeg/shared";
import { expect, test, vi } from "vitest";
import type { Env } from "./env";
import { lookSetting } from "./look";
import { signSession } from "./session";
import { Town } from "./town";

vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));

const memberId = "583231" as MemberId;
const look = parseLook("22535387365")!;
const now = Date.now();

async function setup() {
  let row: { record_visits: number; look: unknown } | null = { record_visits: 1, look: "?" };
  const DB = {
    prepare: (sql: string) => ({
      bind: (id: number, value?: unknown) => ({
        first: async () => {
          expect(id).toBe(Number(memberId));
          if (row && sql.startsWith("UPDATE")) row = { ...row, look: value };
          return row;
        },
      }),
    }),
  };
  const env = { DB, SESSION_SECRET: crypto.randomUUID() } as unknown as Env;
  const cookie = "session=" + await signSession({ memberId, login: "octocat", name: "octocat", exp: now + 60000 }, env.SESSION_SECRET);
  const broadcast = vi.fn(), serializeAttachment = vi.fn();
  const socket = { deserializeAttachment: () => ({ presence: { memberId }, acceptedAt: now }), serializeAttachment };
  const town = Object.assign(Object.create(Town.prototype), {
    env, joining: new Set(), guilds: async () => [], openSockets: () => [socket], broadcast,
  }) as DurableObjectStub<Town> & { joinSettings(id: MemberId): Promise<unknown> };
  const api = (value?: unknown, type = "application/json; charset=utf-8", login = true) => {
    const headers = { cookie: login ? cookie : "", "Content-Type": type };
    const url = "https://example.com/auth/me/look";
    return value === undefined ? lookSetting(new Request(url, { headers }), env, now)
      : lookSetting(new Request(url, { headers, method: "POST", body: JSON.stringify({ look: value }) }), env, now, town);
  };
  return { api, broadcast, serializeAttachment, town, remove: () => { row = null; } };
}

test("読めない姿は未選択。保存すると接続中の人にも、つなぎ直した人にも届く", async () => {
  const { api, town, broadcast, serializeAttachment } = await setup();
  expect(await (await api()).json()).toEqual({ look: null });
  expect(await (await api(look)).json()).toEqual({ look });
  expect(serializeAttachment).toHaveBeenCalledWith({ presence: { memberId, look }, acceptedAt: now });
  expect(broadcast).toHaveBeenCalledWith({ t: "dressed", memberId, look });
  expect(await (await api()).json()).toEqual({ look });
  expect(await town.joinSettings(memberId)).toMatchObject({ record: true, look });
});

test("接続の途中で届いた着替えを古い行で上書きしない", async () => {
  const { town } = await setup();
  const connecting = town.joinSettings(memberId);
  await town.dress(memberId, look);
  expect(await connecting).toMatchObject({ look });
});

test("未ログイン、違う形式、表にいない人は断る", async () => {
  const { api, remove, broadcast } = await setup();
  expect((await api(look, "application/json", false)).status).toBe(401);
  expect((await api(look, "text/plain")).status).toBe(400);
  expect((await api("bad")).status).toBe(400);
  remove();
  expect((await api()).status).toBe(404);
  expect((await api(look)).status).toBe(404);
  expect(broadcast).not.toHaveBeenCalled();
});
