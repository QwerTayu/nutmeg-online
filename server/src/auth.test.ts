import { describe, expect, test } from "vitest";
import { PAGE, PAGE_HEADER } from "@nutmeg/shared";
import { type AuthEnv, callback, login, logout, me } from "./auth";
import type { GithubFetch, GithubUser } from "./github";
import { signSession, verifySession } from "./session";

const env: AuthEnv = {
  GITHUB_CLIENT_ID: "Iv1.example",
  GITHUB_CLIENT_SECRET: "client-secret-example",
  GITHUB_ORG: "nutfes",
  SESSION_SECRET: "session-secret-for-tests",
};
const now = Date.parse("2026-12-16T12:00:00Z");
const DAYS_30_S = 30 * 24 * 60 * 60;
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const USER_URL = "https://api.github.com/user";
const MEMBERSHIP_URL = "https://api.github.com/user/memberships/orgs/nutfes";

// GitHub のドキュメントの見本（https://docs.github.com/en/rest/users/users#get-the-authenticated-user）。
const octocat = {
  login: "octocat",
  id: 1,
  avatar_url: "https://github.com/images/error/octocat_happy.gif",
  name: "monalisa octocat",
};

type Answer = Response | Error;

// GitHub の代わり。URL ごとに決めた応答を返し、受けたリクエストを残す。
function fakeGithub(answers: { token?: Answer; user?: Answer; membership?: Answer } = {}) {
  const received: { url: string; method: string; authorization: string | null; body: string }[] = [];
  const github: GithubFetch = async (request) => {
    received.push({
      url: request.url,
      method: request.method,
      authorization: request.headers.get("Authorization"),
      body: await request.text(),
    });
    const answer = {
      [TOKEN_URL]: answers.token ?? Response.json({ access_token: "ghu_example", token_type: "bearer", scope: "" }),
      [USER_URL]: answers.user ?? Response.json(octocat),
      [MEMBERSHIP_URL]: answers.membership ?? Response.json({ state: "active", role: "member" }),
    }[request.url];
    if (answer === undefined) return new Response("unexpected request", { status: 500 });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { github, received };
}

function memberStore() {
  const saved: { user: GithubUser; now: number }[] = [];
  return { saved, saveMember: async (user: GithubUser, at: number) => void saved.push({ user, now: at }) };
}

function callbackRequest({
  origin = "http://localhost:5173",
  query = "code=a-code&state=the-state",
  cookie = "oauth_state=the-state",
}: { origin?: string; query?: string; cookie?: string | null } = {}): Request {
  return new Request(`${origin}/auth/callback?${query}`, { headers: cookie === null ? {} : { Cookie: cookie } });
}

function setCookie(response: Response, name: string): string | undefined {
  return response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
}

function cookieValue(line: string | undefined): string | null {
  return line?.split(";")[0]?.split("=")[1] ?? null;
}

describe("callback", () => {
  test("logs in an active member of the organization and sends them to the town", async () => {
    const { github } = fakeGithub();
    const store = memberStore();
    const response = await callback(callbackRequest(), env, { github, saveMember: store.saveMember, now });

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/");
    const session = await verifySession(cookieValue(setCookie(response, "session")), env.SESSION_SECRET, now);
    expect(session).toEqual({ memberId: "1", login: "octocat", name: "monalisa octocat", exp: now + DAYS_30_S * 1000 });
    expect(store.saved).toEqual([
      {
        user: {
          memberId: "1",
          login: "octocat",
          name: "monalisa octocat",
          avatarUrl: "https://github.com/images/error/octocat_happy.gif",
        },
        now,
      },
    ]);
  });

  test("sets the session cookie for 30 days, HttpOnly and SameSite=Lax, and Secure only on https", async () => {
    const onHttp = await callback(callbackRequest(), env, { github: fakeGithub().github, saveMember: memberStore().saveMember, now });
    const httpCookie = setCookie(onHttp, "session");
    expect(httpCookie).toContain(`Max-Age=${DAYS_30_S}`);
    expect(httpCookie).toContain("Path=/;");
    expect(httpCookie).toContain("HttpOnly");
    expect(httpCookie).toContain("SameSite=Lax");
    expect(httpCookie).not.toContain("Secure");

    const onHttps = await callback(callbackRequest({ origin: "https://example.com" }), env, {
      github: fakeGithub().github,
      saveMember: memberStore().saveMember,
      now,
    });
    expect(setCookie(onHttps, "session")).toContain("Secure");
  });

  test("clears the one-time state cookie", async () => {
    const response = await callback(callbackRequest(), env, { github: fakeGithub().github, saveMember: memberStore().saveMember, now });
    expect(setCookie(response, "oauth_state")).toMatch(/^oauth_state=; Max-Age=0;/);
  });

  test("sends GitHub the code with the app's credentials, then asks with the user's token", async () => {
    const { github, received } = fakeGithub();
    await callback(callbackRequest(), env, { github, saveMember: memberStore().saveMember, now });

    expect(received.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `POST ${TOKEN_URL}`,
      `GET ${USER_URL}`,
      `GET ${MEMBERSHIP_URL}`,
    ]);
    expect(JSON.parse(received[0]?.body ?? "null")).toEqual({
      client_id: "Iv1.example",
      client_secret: "client-secret-example",
      code: "a-code",
      redirect_uri: "http://localhost:5173/auth/callback",
    });
    expect(received.slice(1).map((request) => request.authorization)).toEqual(["Bearer ghu_example", "Bearer ghu_example"]);
  });

  test.each([
    ["has no membership", Response.json({ message: "Not Found" }, { status: 404 })],
    ["has not accepted the invitation", Response.json({ state: "pending", role: "member" })],
  ])("shows a user who %s a members-only page, without logging them in", async (_, membership) => {
    const store = memberStore();
    const response = await callback(callbackRequest(), env, {
      github: fakeGithub({ membership }).github,
      saveMember: store.saveMember,
      now,
    });

    expect(response.status).toBe(403);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(await response.text()).toContain("Organization nutfes");
    expect(setCookie(response, "session")).toBeUndefined();
    expect(store.saved).toEqual([]);
  });

  test.each([
    ["a state that does not match the cookie", { query: "code=a-code&state=another-state" }],
    ["no state cookie", { cookie: null }],
    ["no state", { query: "code=a-code" }],
    ["no code, as after cancelling on GitHub", { query: "error=access_denied&state=the-state" }],
  ])("refuses a return with %s before asking GitHub", async (_, request) => {
    const { github, received } = fakeGithub();
    const store = memberStore();
    const response = await callback(callbackRequest(request), env, { github, saveMember: store.saveMember, now });

    expect(response.status).toBe(400);
    expect(await response.text()).toContain('href="/auth/login"');
    expect(setCookie(response, "session")).toBeUndefined();
    expect(received).toEqual([]);
    expect(store.saved).toEqual([]);
  });

  test.each([
    ["refuses the code", { token: Response.json({ error: "bad_verification_code" }) }],
    ["fails to answer who the user is", { user: new Response("oops", { status: 500 }) }],
    ["refuses to say whether they are a member", { membership: Response.json({ message: "Forbidden" }, { status: 403 }) }],
    ["cannot be reached", { token: new TypeError("fetch failed") }],
  ])("shows an error page, without logging in, when GitHub %s", async (_, answers) => {
    const store = memberStore();
    const response = await callback(callbackRequest(), env, { github: fakeGithub(answers).github, saveMember: store.saveMember, now });

    expect(response.status).toBe(502);
    expect(await response.text()).toContain("GitHub とのやり取りに失敗しました");
    expect(setCookie(response, "session")).toBeUndefined();
    expect(store.saved).toEqual([]);
  });
});

describe("login", () => {
  test("sends the browser to GitHub with the app's client id, a callback on the same origin, and a state it also keeps in a cookie", () => {
    const response = login(new Request("https://example.com/auth/login"), env);
    const location = new URL(response.headers.get("Location") ?? "");

    expect(response.status).toBe(302);
    expect(`${location.origin}${location.pathname}`).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("client_id")).toBe("Iv1.example");
    expect(location.searchParams.get("redirect_uri")).toBe("https://example.com/auth/callback");
    expect(location.href).not.toContain(env.GITHUB_CLIENT_SECRET);
    const state = location.searchParams.get("state");
    expect(state).toMatch(/^[0-9a-f]{64}$/);
    expect(setCookie(response, "oauth_state")).toBe(`oauth_state=${state}; Max-Age=600; Path=/auth; HttpOnly; SameSite=Lax; Secure`);
  });

  test("makes a new state each time", () => {
    const state = () => new URL(login(new Request("https://example.com/auth/login"), env).headers.get("Location") ?? "").searchParams.get("state");
    expect(state()).not.toBe(state());
  });
});

describe("me and logout", () => {
  test("me answers who is logged in", async () => {
    const value = await signSession({ memberId: "1" as never, login: "octocat", name: "monalisa octocat", exp: now + 1000 }, env.SESSION_SECRET);
    const response = await me(new Request("https://example.com/auth/me", { headers: { Cookie: `session=${value}`, [PAGE_HEADER]: PAGE } }), env, now);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ memberId: "1", login: "octocat", name: "monalisa octocat" });
  });

  // 前の版の画面は、つなぎ直す前に聞いた /auth/me が 401 なら、自分を読み直す。
  test.each([["番号を送らない", {}], ["番号が違う", { [PAGE_HEADER]: "0" }]])("ログインしていても、%s画面には 401 を返す", async (_, headers) => {
    const value = await signSession({ memberId: "1" as never, login: "octocat", name: "monalisa octocat", exp: now + 1000 }, env.SESSION_SECRET);
    const response = await me(new Request("https://example.com/auth/me", { headers: { Cookie: `session=${value}`, ...headers } }), env, now);
    expect(response.status).toBe(401);
  });

  test("me is 401 without a session", async () => {
    const response = await me(new Request("https://example.com/auth/me"), { ...env, GITHUB_ORG: "octo-org" }, now);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ org: "octo-org" });
  });

  test("logout clears the session cookie", () => {
    expect(setCookie(logout(new Request("https://example.com/auth/logout", { method: "POST" })), "session")).toMatch(
      /^session=; Max-Age=0; Path=\/;/,
    );
  });
});
