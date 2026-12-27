import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { PAGE, PAGE_HEADER } from "../shared/src/page.ts";
import { type FakeMember, SESSION_COOKIE, devVar, signedSession } from "./dev-session.ts";

// Vite を通したときと、wrangler dev にじかに送ったときの両方で確かめる。
const BASES = [
  { label: "Vite", url: process.env.AUTH_VITE_URL ?? "http://localhost:5173" },
  { label: "wrangler", url: process.env.AUTH_WORKER_URL ?? "http://127.0.0.1:8787" },
];
const STATE_COOKIE = "oauth_state";
const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const MEMBER: FakeMember = { memberId: "1001", login: "test-a", name: "テスト A" };

function check(condition: boolean, label: string, detail?: unknown): asserts condition {
  if (!condition) throw new Error(`NG  ${label}${detail === undefined ? "" : `\n    ${JSON.stringify(detail)}`}`);
  console.log(`ok  ${label}`);
}

function get(url: string, init: { cookie?: string; method?: string; page?: string } = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (init.cookie !== undefined) headers.Cookie = init.cookie;
  if (init.page !== undefined) headers[PAGE_HEADER] = init.page;
  return fetch(url, { method: init.method ?? "GET", headers, redirect: "manual" });
}

// Set-Cookie の 1 つを、名前・値・属性に分ける。
function setCookie(response: Response, name: string): { value: string; attributes: string[] } | undefined {
  for (const line of response.headers.getSetCookie()) {
    const [pair = "", ...attributes] = line.split(";").map((part) => part.trim());
    const at = pair.indexOf("=");
    if (pair.slice(0, at) === name) return { value: pair.slice(at + 1), attributes: attributes.map((a) => a.toLowerCase()) };
  }
  return undefined;
}

// WebSocket の API では、断られたときの状態コードが読めない。node:http で握手だけを送って読む。
function handshakeStatus(base: string, cookie?: string): Promise<number> {
  const headers: Record<string, string> = {
    Connection: "Upgrade",
    Upgrade: "websocket",
    "Sec-WebSocket-Version": "13",
    "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
  };
  if (cookie !== undefined) headers.Cookie = cookie;
  return new Promise((resolve, reject) => {
    const req = request(new URL("/ws", base), { headers });
    req.on("response", (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    req.on("upgrade", (_response, socket) => {
      socket.destroy();
      resolve(101);
    });
    req.on("error", reject);
    req.end();
  });
}

async function checkSessions(label: string, base: string): Promise<void> {
  const session = `${SESSION_COOKIE}=${signedSession(MEMBER)}`;
  const [, signature] = signedSession(MEMBER).split(".");
  const [otherPayload] = signedSession({ ...MEMBER, memberId: "1002" }).split(".");
  const cookies = {
    tampered: `${SESSION_COOKIE}=${otherPayload}.${signature}`,
    otherSecret: `${SESSION_COOKIE}=${signedSession(MEMBER, { secret: "another-secret" })}`,
    expired: `${SESSION_COOKIE}=${signedSession(MEMBER, { exp: Date.now() - 1000 })}`,
  };

  const anonymous = await get(`${base}/auth/me`);
  check(anonymous.status === 401, `[${label}] Cookie がなければ、/auth/me は 401`, anonymous.status);
  const old = await get(`${base}/auth/me`, { cookie: session });
  check(old.status === 401, `[${label}] 署名した Cookie があっても、版の番号を送らない前の画面には、/auth/me は 401`, old.status);
  const me = await get(`${base}/auth/me`, { cookie: session, page: PAGE });
  const body: unknown = me.ok ? await me.json() : me.status;
  check(
    me.status === 200 && typeof body === "object" && body !== null && "memberId" in body && body.memberId === MEMBER.memberId &&
      "name" in body && body.name === MEMBER.name,
    `[${label}] 署名した Cookie があれば、/auth/me は 200 で、Cookie の本人を返す`,
    body,
  );
  for (const [kind, cookie] of [
    ["署名のあとで中身を変えた", cookies.tampered],
    ["別の鍵で署名した", cookies.otherSecret],
    ["期限の切れた", cookies.expired],
  ] as const) {
    const response = await get(`${base}/auth/me`, { cookie, page: PAGE });
    check(response.status === 401, `[${label}] ${kind} Cookie では、/auth/me は 401`, response.status);
  }

  check((await handshakeStatus(base)) === 401, `[${label}] Cookie がなければ、/ws は 401 で断る`);
  for (const [kind, cookie] of [
    ["署名のあとで中身を変えた", cookies.tampered],
    ["期限の切れた", cookies.expired],
  ] as const) {
    const status = await handshakeStatus(base, cookie);
    check(status === 401, `[${label}] ${kind} Cookie では、/ws は 401 で断る`, status);
  }
  const accepted = await handshakeStatus(base, session);
  check(accepted === 101, `[${label}] 署名した Cookie があれば、/ws はつながる`, accepted);
}

async function checkLogin(label: string, base: string): Promise<void> {
  const response = await get(`${base}/auth/login`);
  const location = new URL(response.headers.get("Location") ?? "about:blank");
  check(
    response.status === 302 && `${location.origin}${location.pathname}` === AUTHORIZE_URL,
    `[${label}] /auth/login は GitHub の認可の画面に 302 で送る`,
    { status: response.status, to: `${location.origin}${location.pathname}` },
  );
  check(
    location.searchParams.get("client_id") === devVar("GITHUB_CLIENT_ID"),
    `[${label}] 送る先の client_id が、.dev.vars の GITHUB_CLIENT_ID と同じ`,
  );
  check(!location.href.includes(devVar("GITHUB_CLIENT_SECRET")), `[${label}] 送る先の URL に、client secret が入っていない`);
  const redirectUri = location.searchParams.get("redirect_uri");
  check(
    redirectUri === `${base}/auth/callback`,
    `[${label}] redirect_uri は、開いた URL のオリジンの /auth/callback`,
    redirectUri,
  );
  const state = location.searchParams.get("state");
  const stateCookie = setCookie(response, STATE_COOKIE);
  check(
    state !== null && state.length >= 32 && stateCookie?.value === state,
    `[${label}] state を付けて送り、同じ値を Cookie ${STATE_COOKIE} に入れる`,
    { stateLength: state?.length, cookieMatches: stateCookie?.value === state },
  );
  check(
    stateCookie.attributes.includes("httponly") && stateCookie.attributes.includes("samesite=lax"),
    `[${label}] state の Cookie は HttpOnly で SameSite=Lax`,
    stateCookie.attributes,
  );

  const callback = `${base}/auth/callback?code=check-auth&state=${state}`;
  const mismatched = await get(callback, { cookie: `${STATE_COOKIE}=${"0".repeat(state.length)}` });
  check(
    mismatched.status === 400 && setCookie(mismatched, SESSION_COOKIE) === undefined,
    `[${label}] state が Cookie と合わない /auth/callback は、400 でログインさせない`,
    mismatched.status,
  );
  const noCookie = await get(callback);
  check(
    noCookie.status === 400 && setCookie(noCookie, SESSION_COOKIE) === undefined,
    `[${label}] state の Cookie がない /auth/callback は、400 でログインさせない`,
    noCookie.status,
  );

  const logout = await get(`${base}/auth/logout`, { method: "POST", cookie: `${SESSION_COOKIE}=${signedSession(MEMBER)}` });
  const cleared = setCookie(logout, SESSION_COOKIE);
  check(
    logout.ok && cleared?.value === "" && cleared.attributes.includes("max-age=0"),
    `[${label}] /auth/logout は、ログインの Cookie を消す`,
    { status: logout.status, cleared },
  );
}

async function main(): Promise<void> {
  for (const { label, url } of BASES) {
    await checkSessions(label, url);
    await checkLogin(label, url);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
