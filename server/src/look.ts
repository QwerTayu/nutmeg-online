import { isRecord, parseJson, parseLook } from "@nutmeg/shared";
import type { Env } from "./env";
import { sessionOf } from "./session";
import type { Town } from "./town";

export async function lookSetting(request: Request, env: Env, now: number, town?: DurableObjectStub<Town>): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, now);
  if (!session) return new Response("login required", { status: 401 });
  const { memberId } = session;
  const missing = () => new Response("not in the member table", { status: 404 });
  if (!town) {
    const row = await env.DB.prepare("SELECT look FROM members WHERE github_id = ?").bind(Number(memberId)).first();
    return row ? Response.json({ look: parseLook(row.look) }) : missing();
  }
  const json = request.headers.get("Content-Type")?.split(";")[0]?.trim() === "application/json";
  const data = json && parseJson(await request.text());
  const look = isRecord(data) && parseLook(data.look);
  if (!look) return new Response("expected { look } as JSON", { status: 400 });
  const row = await env.DB.prepare("UPDATE members SET look = ?2 WHERE github_id = ?1 RETURNING look")
    .bind(Number(memberId), look).first();
  if (!row) return missing();
  await town.dress(memberId, look);
  return Response.json({ look });
}
