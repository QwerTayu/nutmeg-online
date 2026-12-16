import { parseGithubWebhook } from "@nutmeg/shared";
import { callback, login, logout, me } from "./auth";
import type { Env } from "./env";
import type { GithubUser } from "./github";
import { sessionOf } from "./session";
import { verifyGithubSignature } from "./signature";

export { Town } from "./town";

type Route = (request: Request, env: Env) => Promise<Response> | Response;

const ROUTES: Record<string, Route> = {
  "GET /ws": enterTown,
  "POST /webhooks/github": receiveGithubWebhook,
  "GET /auth/login": login,
  "GET /auth/callback": (request, env) =>
    callback(request, env, {
      github: (githubRequest) => fetch(githubRequest),
      saveMember: (user, now) => saveMember(env.DB, user, now),
      now: Date.now(),
    }),
  "GET /auth/me": (request, env) => me(request, env, Date.now()),
  "POST /auth/logout": logout,
};

export default {
  async fetch(request, env): Promise<Response> {
    const route = ROUTES[`${request.method} ${new URL(request.url).pathname}`];
    return route ? route(request, env) : new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

// 町に入る。ログインの Cookie がなければ、町の Durable Object を起こさずに 401 で断る。
async function enterTown(request: Request, env: Env): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, Date.now());
  if (session === null) return new Response("login required", { status: 401 });
  return env.TOWN.getByName("town").fetch(request);
}

async function receiveGithubWebhook(request: Request, env: Env): Promise<Response> {
  const body = new Uint8Array(await request.arrayBuffer());
  const signature = request.headers.get("X-Hub-Signature-256");
  if (!(await verifyGithubSignature({ secret: env.GITHUB_WEBHOOK_SECRET, body, signature }))) {
    return new Response("bad signature", { status: 401 });
  }
  const events = parseGithubWebhook({
    event: request.headers.get("X-GitHub-Event"),
    deliveryId: request.headers.get("X-GitHub-Delivery"),
    body: new TextDecoder().decode(body),
  });
  if (events === null) return new Response("malformed payload", { status: 400 });
  console.log("github activity", JSON.stringify(events));
  return new Response(null, { status: 202 });
}

// 初めてログインした人はメンバーの表に足し、2 回目からはログイン名・表示名・アバターと最後にログインした時刻を書き直す。
async function saveMember(db: D1Database, user: GithubUser, now: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO members (github_id, login, name, avatar_url, first_seen_at, last_login_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
       ON CONFLICT (github_id) DO UPDATE SET
         login = excluded.login, name = excluded.name, avatar_url = excluded.avatar_url, last_login_at = excluded.last_login_at`,
    )
    .bind(Number(user.memberId), user.login, user.name, user.avatarUrl, now)
    .run();
}
