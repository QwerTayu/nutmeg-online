import { type MemberId, isRecord, parseLook } from "@nutmeg/shared";
import { parseOptIn } from "./activity";
import type { Env } from "./env";
import { sessionOf } from "./session";
import type { Town } from "./town";

// 町に来た時刻を記録するか（PLAN.md の段階 6）。D1 の members の record_visits に持ち、初めはオン。

const SETTING = "SELECT record_visits FROM members WHERE github_id = ?";

// D1 の members の行から読む。行がなければ null。
export function parseRecordVisits(row: unknown): boolean | null {
  if (!isRecord(row) || (row.record_visits !== 0 && row.record_visits !== 1)) return null;
  return row.record_visits === 1;
}

// 町の Durable Object が、つないだ人を記録するかを D1 に聞く。D1 にいない人（手元の仮のメンバー）は記録しない。
// D1 に聞けなかったときは両方 null を返し、町は記録も、記録を消すこともしない。
export async function memberSettings(db: D1Database, memberId: MemberId) {
  try {
    const row = await db.prepare("SELECT record_visits, look FROM members WHERE github_id = ?").bind(Number(memberId)).first();
    return { record: parseRecordVisits(row) ?? false, look: parseLook(row?.look) };
  } catch (error) {
    console.error("町の設定を読めない", error);
    return { record: null, look: null };
  }
}

// 記録するかを返す（{ "optIn": true | false }）。D1 にいない人は 404。
export async function readVisitSetting(request: Request, env: Env, now: number): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, now);
  if (session === null) return new Response("login required", { status: 401 });
  return settingResponse(parseRecordVisits(await env.DB.prepare(SETTING).bind(Number(session.memberId)).first()));
}

// 記録するかを切り替える（本文は { "optIn": true | false } の JSON）。D1 に書いてから、町に伝える。
// 町は、切ったらその人の行とまとめた数字を消し、入れたら、町にいればそのときから書く。町に伝え損ねても、次につないだときに D1 から読み直す。
export async function writeVisitSetting(request: Request, env: Env, town: DurableObjectStub<Town>, now: number): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, now);
  if (session === null) return new Response("login required", { status: 401 });
  const optIn = parseOptIn(request.headers.get("Content-Type"), await request.text());
  if (optIn === null) return new Response("expected { optIn: boolean } as JSON", { status: 400 });
  const row = await env.DB.prepare("UPDATE members SET record_visits = ?2 WHERE github_id = ?1 RETURNING record_visits")
    .bind(Number(session.memberId), optIn ? 1 : 0)
    .first();
  const record = parseRecordVisits(row);
  if (record !== null) await town.recordVisits(session.memberId, record);
  return settingResponse(record);
}

function settingResponse(record: boolean | null): Response {
  if (record === null) return new Response("not in the member table", { status: 404 });
  return Response.json({ optIn: record });
}
