import { pushApi } from "./push";
import { readOptIn, receiveGithubWebhook, writeOptIn } from "./activity";
import { callback, login, logout, me } from "./auth";
import type { Env } from "./env";
import type { GithubUser } from "./github";
import { readCookie, sessionOf } from "./session";
import type { Town } from "./town";
import { lookSetting } from "./look";
import { readVisitSetting, writeVisitSetting } from "./visits";

export { Town } from "./town";

type Route = (request: Request, env: Env) => Promise<Response> | Response;

const ROUTES: Record<string, Route> = {
  "GET /auth/me/push": pushApi,
  "PUT /auth/me/push": pushApi,
  "POST /auth/me/push": pushApi,
  "DELETE /auth/me/push": pushApi,
  "GET /ws": enterTown,
  "POST /webhooks/github": (request, env) => receiveGithubWebhook(request, env, townOf(request, env)),
  "GET /auth/login": login,
  "GET /auth/callback": (request, env) =>
    callback(request, env, {
      github: (githubRequest) => fetch(githubRequest),
      saveMember: (user, now) => saveMember(env.DB, user, now),
      now: Date.now(),
    }),
  "GET /auth/me/look": (request, env) => lookSetting(request, env, Date.now()),
  "POST /auth/me/look": (request, env) => lookSetting(request, env, Date.now(), townOf(request, env)),
  "GET /auth/me": (request, env) => me(request, env, Date.now()),
  "GET /auth/me/activity": (request, env) => readOptIn(request, env, Date.now()),
  "POST /auth/me/activity": (request, env) => writeOptIn(request, env, townOf(request, env), Date.now()),
  "GET /auth/me/visits": (request, env) => readVisitSetting(request, env, Date.now()),
  "POST /auth/me/visits": (request, env) => writeVisitSetting(request, env, townOf(request, env), Date.now()),
  "POST /auth/logout": logout,
};

export default {
  async fetch(request, env): Promise<Response> {
    const route = ROUTES[`${request.method} ${new URL(request.url).pathname}`];
    return route ? route(request, env) : new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

// 町は 1 つ。手元の wrangler dev でだけ、確かめるスクリプト（scripts/check-grow.ts）が Cookie の dev_town で別の町を選べる。
// 走らせるたびに新しい町で確かめ、手元の町の鐘楼を建て終えないようにするため。process.env.NODE_ENV は wrangler が
// バンドルするときに置き換える文字列で、wrangler deploy では "production" になるので、本番の Worker ではいつも同じ町になる。
const TOWN = "town";

function townOf(request: Request, env: Env): DurableObjectStub<Town> {
  const name = process.env.NODE_ENV === "development" ? devTownName(request) : TOWN;
  return env.TOWN.getByName(name);
}

function devTownName(request: Request): string {
  const dev = readCookie(request, "dev_town");
  return dev !== null && /^check-[0-9a-f]{16}$/.test(dev) ? dev : TOWN;
}

// 町に入る。ログインの Cookie がなければ、町の Durable Object を起こさずに 401 で断る。
async function enterTown(request: Request, env: Env): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, Date.now());
  if (session === null) return new Response("login required", { status: 401 });
  return townOf(request, env).fetch(request);
}

// 初めてログインした人はメンバーの表に足し、2 回目からはログイン名・表示名・アバターと最後にログインした時刻を書き直す。
// 活動を読む希望（activity_opt_in・opted_in_at）は書き換えない。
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
