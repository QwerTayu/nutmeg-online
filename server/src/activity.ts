import {
  type ActivityEvent,
  type ActivityKind,
  type CountedActivity,
  RESOURCES,
  isRecord,
  parseGithubWebhook,
  parseJson,
} from "@nutmeg/shared";
import type { Env } from "./env";
import { sessionOf } from "./session";
import { verifyGithubSignature } from "./signature";
import type { Town } from "./town";

// 活動を読む希望（PLAN.md の決めたこと）。optedInAt はオンにした時刻（ミリ秒）で、オフなら null。
export type Consent = { readonly name: string; readonly optedInAt: number | null };

// D1 の members の行（name・activity_opt_in・opted_in_at）から読む。行がなければ null。
export function parseConsent(row: unknown): Consent | null {
  if (!isRecord(row) || typeof row.name !== "string") return null;
  const optedInAt = row.activity_opt_in === 1 && typeof row.opted_in_at === "number" ? row.opted_in_at : null;
  return { name: row.name, optedInAt };
}

// その人の、その時刻の活動を数えるか。希望がオンの人の、オンにした時刻からあとの活動だけを数え、さかのぼらない。
// D1 にいない人（consent が null）は数えない。
export function counts(consent: Consent | null, at: number): boolean {
  return consent !== null && consent.optedInAt !== null && at >= consent.optedInAt;
}

// 切り替えのリクエストの本文 { "optIn": true | false } を読む。JSON でなければ null。
// フォームの形（ほかのサイトからでも送れる）では受けない。
export function parseOptIn(contentType: string | null, body: string): boolean | null {
  if (contentType?.split(";")[0]?.trim() !== "application/json") return null;
  const data = parseJson(body);
  return isRecord(data) && typeof data.optIn === "boolean" ? data.optIn : null;
}

const MEMBER = "SELECT settings_confirmed, name, activity_opt_in, opted_in_at FROM members WHERE github_id = ?";

// GitHub の webhook。署名を確かめて読み、希望した人の活動だけを D1 の activities に書き、町の Durable Object に積ませる。
// GitHub が同じ配達を送り直しても、D1 には 1 回だけ書き、町も 1 回だけ積む（PLAN.md の決めたこと）。
export async function receiveGithubWebhook(request: Request, env: Env, town: DurableObjectStub<Town>): Promise<Response> {
  const body = new Uint8Array(await request.arrayBuffer());
  const signature = request.headers.get("X-Hub-Signature-256");
  if (!(await verifyGithubSignature({ secret: env.GITHUB_WEBHOOK_SECRET, body, signature }))) {
    return new Response("bad signature", { status: 401 });
  }
  const deliveryId = request.headers.get("X-GitHub-Delivery");
  const events = parseGithubWebhook({ event: request.headers.get("X-GitHub-Event"), deliveryId, body: new TextDecoder().decode(body) });
  if (events === null || deliveryId === null) return new Response("malformed payload", { status: 400 });

  const now = Date.now();
  for (const [ordinal, event] of events.entries()) await record(env.DB, event, ordinal, now);
  const counted = await countedIn(env.DB, deliveryId);
  if (counted.length > 0) await town.grow(counted);
  // 誰の活動かは書かない（希望していない人の活動を、ログにも残さない）。
  console.log("github activity", JSON.stringify({ deliveryId, events: events.length, counted: counted.length }));
  return new Response(null, { status: 202 });
}

// 数える活動なら、D1 に書く。同じ配達の同じ件目が前に書いてあれば、何もしない。
async function record(db: D1Database, event: ActivityEvent, ordinal: number, now: number): Promise<void> {
  if (!counts(parseConsent(await db.prepare(MEMBER).bind(event.githubUserId).first()), event.at)) return;
  await db
    .prepare(
      `INSERT INTO activities (delivery_id, ordinal, member_id, kind, amount, occurred_at, received_at, repository) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT (delivery_id, ordinal) DO NOTHING`,
    )
    .bind(event.deliveryId, ordinal, event.githubUserId, event.kind, RESOURCES[event.kind], event.at, now, event.repository ?? null)
    .run();
}

// その配達で数えた活動（今書いたものと、前の配達で書いたもの）。前の配達で町に積み損ねていても、送り直しで積める。
// 積み済みのものは、町の Durable Object が除く。
async function countedIn(db: D1Database, deliveryId: string): Promise<CountedActivity[]> {
  const { results } = await db
    .prepare(
      `SELECT a.delivery_id, a.ordinal, a.kind, a.amount, g.plot, m.name FROM activities a JOIN members m ON m.github_id = a.member_id
       LEFT JOIN guild_repositories g ON g.repository = a.repository
       WHERE a.delivery_id = ? ORDER BY a.ordinal`,
    )
    .bind(deliveryId)
    .all();
  return results.flatMap((row) => {
    const { delivery_id, ordinal, kind, amount, name } = row;
    const known = typeof kind === "string" && Object.hasOwn(RESOURCES, kind);
    if (typeof delivery_id !== "string" || typeof ordinal !== "number") return [];
    if (!known || typeof amount !== "number" || typeof name !== "string") return [];
    return [{ ...(typeof row.plot === "number" ? { plot: row.plot } : {}), key: `${delivery_id}#${ordinal}`, name, kind: kind as ActivityKind, amount }];
  });
}

// 活動を読む希望と、何を読むかを伝えるための Organization の名前を返す。D1 にいない人（手元の仮のメンバー）は 404。
export async function readOptIn(request: Request, env: Env, now: number): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, now);
  if (session === null) return new Response("login required", { status: 401 });
  const row = await env.DB.prepare(MEMBER).bind(Number(session.memberId)).first();
  return settingResponse(parseConsent(row), env, row?.settings_confirmed === 1);
}

// 活動を読む希望を切り替える。オンにした時刻は、オフからオンにしたときだけ入れ、オフにすると消す。
export async function writeOptIn(request: Request, env: Env, town: DurableObjectStub<Town>, now: number): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, now);
  if (session === null) return new Response("login required", { status: 401 });
  const body = await request.text();
  const data = parseJson(body);
  const visits = isRecord(data) ? data.recordVisits : undefined;
  if (visits !== undefined && typeof visits !== "boolean") return new Response("invalid recordVisits", { status: 400 });
  const optIn = parseOptIn(request.headers.get("Content-Type"), body);
  if (optIn === null) return new Response("expected { optIn: boolean } as JSON", { status: 400 });
  const row = await env.DB.prepare(
    `UPDATE members SET
       record_visits = COALESCE(?4, record_visits),
       settings_confirmed = CASE WHEN ?4 IS NULL THEN settings_confirmed ELSE 1 END,
       activity_opt_in = ?2,
       opted_in_at = CASE WHEN ?2 = 0 THEN NULL WHEN activity_opt_in = 1 THEN opted_in_at ELSE ?3 END
     WHERE github_id = ?1 AND (?4 IS NULL OR settings_confirmed = 0)
     RETURNING settings_confirmed, name, activity_opt_in, opted_in_at`,
  )
    .bind(Number(session.memberId), optIn ? 1 : 0, now, visits === undefined ? null : Number(visits))
    .first();
  if (visits !== undefined) {
    if (!row) return readOptIn(request, env, now);
    await town.recordVisits(session.memberId, visits);
  }
  return settingResponse(parseConsent(row), env, row?.settings_confirmed === 1);
}

function settingResponse(consent: Consent | null, env: Env, confirmed: boolean): Response {
  if (consent === null) return new Response("not in the member table", { status: 404 });
  return Response.json({ confirmed, optedInAt: consent.optedInAt, org: env.GITHUB_ORG });
}
