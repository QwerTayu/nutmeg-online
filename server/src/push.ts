import { isRecord } from "@nutmeg/shared";
import type { Env } from "./env";
import { sessionOf } from "./session";
import { deliver, type Device } from "./web-push";

type Settings = { selected: string | null; start: number; end: number };
const hour = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 24;

function allowed(endpoint: string) {
  if (!URL.canParse(endpoint) || endpoint.length > 4096) return false;
  const url = new URL(endpoint);
  if (process.env.NODE_ENV === "development" && url.origin === "http://127.0.0.1:8798") return true;
  return ["https://fcm.googleapis.com", "https://updates.push.services.mozilla.com", "https://web.push.apple.com"].includes(url.origin)
    || /^https:\/\/[a-z0-9-]+\.(notify\.windows\.com|push\.apple\.com)$/.test(url.origin);
}

export async function pushApi(request: Request, env: Env) {
  const session = await sessionOf(request, env.SESSION_SECRET, Date.now());
  if (!session) return new Response(null, { status: 401 });
  const id = Number(session.memberId);
  const sql = (query: string) => env.DB.prepare(query);
  const bad = () => new Response(null, { status: 400 });
  if (request.method === "GET") {
    const setting = await sql("SELECT selected,start,end FROM push_settings WHERE member=?").bind(id).first<Settings>();
    const members = await sql("SELECT CAST(github_id AS TEXT) AS id,name FROM members WHERE github_id<>? ORDER BY name").bind(id).all();
    return Response.json({
      publicKey: env.VAPID_PUBLIC_KEY, members: members.results,
      selected: setting?.selected ? JSON.parse(setting.selected) : null,
      start: setting?.start ?? 8, end: setting?.end ?? 23,
    }, { headers: { "Cache-Control": "no-store" } });
  }
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return bad();
  const data = await request.json().catch(() => null);
  if (!isRecord(data)) return bad();
  const { endpoint, keys, selected, start, end } = data;
  if (request.method === "PUT") {
    if (!hour(start) || !hour(end) || (selected !== null && (!Array.isArray(selected)
      || !selected.every(v => typeof v === "string" && /^\d{1,16}$/.test(v))))) return bad();
    await sql("INSERT OR REPLACE INTO push_settings(member,selected,start,end) VALUES(?,?,?,?)")
      .bind(id, selected === null ? null : JSON.stringify(selected), start, end).run();
  } else {
    if (typeof endpoint !== "string" || !allowed(endpoint)) return bad();
    if (request.method === "DELETE") {
      await sql("DELETE FROM push_devices WHERE member=? AND endpoint=?").bind(id, endpoint).run();
    } else {
      if (!isRecord(keys) || typeof keys.auth !== "string" || !/^[\w-]{22}$/.test(keys.auth)
        || typeof keys.p256dh !== "string" || !/^[\w-]{87}$/.test(keys.p256dh)) return bad();
      if (data.check === true) {
        const found = await sql("SELECT 1 FROM push_devices WHERE member=? AND endpoint=? AND auth=?").bind(id, endpoint, keys.auth).first();
        return Response.json(Boolean(found));
      }
      await sql("INSERT OR REPLACE INTO push_devices(member,endpoint,auth,p256dh) VALUES(?,?,?,?)")
        .bind(id, endpoint, keys.auth, keys.p256dh).run();
    }
  }
  return new Response(null, { status: 204 });
}

export function eligible(row: Settings & { member: number }, visitor: string, here: Set<string>, now: number) {
  const id = String(row.member);
  if (id === visitor || here.has(id) || visitor.startsWith("bot:")) return false;
  if (row.selected && !JSON.parse(row.selected).includes(visitor)) return false;
  const h = (new Date(now).getUTCHours() + 9) % 24;
  return row.start > row.end ? h >= row.start || h < row.end : h >= row.start && h < row.end;
}

export function due(last: number | undefined, now: number) {
  return last === undefined || now - last >= 30 * 60_000;
}

export async function notify(env: Env, kv: DurableObjectStorage["kv"], visitor: string, name: string, here: Set<string>, now: number) {
  const key = "push:" + visitor;
  if (!env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY || !env.VAPID_SUBJECT || !due(kv.get<number>(key), now)) return;
  const { results } = await env.DB.prepare(`SELECT member,endpoint,auth,p256dh,selected,
    COALESCE(start,8) AS start, COALESCE(end,23) AS end FROM push_devices LEFT JOIN push_settings USING(member)`)
    .all<Device & Settings & { member: number }>();
  const targets = results.filter(row => eligible(row, visitor, here, now));
  if (!targets.length || !due(kv.get<number>(key), now)) return;
  kv.put(key, now);
  const message = JSON.stringify({ tag: visitor, body: name + "さんが町に来ました" });
  await Promise.allSettled(targets.map(device => deliver(env, device, message)));
}
