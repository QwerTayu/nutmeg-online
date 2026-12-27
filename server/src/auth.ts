import { PAGE, PAGE_HEADER } from "@nutmeg/shared";
import type { Env } from "./env";
import { type GithubFetch, type GithubUser, type Membership, exchangeCode, fetchMembership, fetchUser } from "./github";
import { SESSION_COOKIE, type Session, readCookie, sessionOf, signSession } from "./session";

export type AuthEnv = Pick<Env, "GITHUB_CLIENT_ID" | "GITHUB_CLIENT_SECRET" | "GITHUB_ORG" | "SESSION_SECRET">;

export type CallbackDeps = {
  readonly github: GithubFetch;
  // ログインした人をメンバーの表に書く（初めての人は作り、2 回目からは名前などを書き直す）。
  readonly saveMember: (user: GithubUser, now: number) => Promise<void>;
  readonly now: number;
};

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const STATE_COOKIE = "oauth_state";
const STATE_MAX_AGE_S = 10 * 60;
const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

// GitHub の認可の画面に送る。戻ってきたときに同じ人のブラウザかを確かめるため、state をくじで作って Cookie にも入れる。
export function login(request: Request, env: AuthEnv): Response {
  const state = randomState();
  const authorize = new URL(AUTHORIZE_URL);
  authorize.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", callbackUrl(request));
  authorize.searchParams.set("state", state);
  return redirect(authorize.href, [cookie(request, STATE_COOKIE, state, STATE_MAX_AGE_S, "/auth")]);
}

// GitHub の認可の画面から戻ってきたところ。Organization のメンバーなら、ログインの Cookie を入れて町に送る。
export async function callback(request: Request, env: AuthEnv, deps: CallbackDeps): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  const state = params.get("state");
  // state は 1 回しか使わないので、どの結果でも消す。
  const clearState = cookie(request, STATE_COOKIE, "", 0, "/auth");
  // state が Cookie と合わなければ、ほかのサイトに踏まされた戻り先か、別のタブで始めたログイン。
  // 認可の画面で取りやめたとき（error=access_denied）も、code がないのでここに来る。
  if (code === null || state === null || state !== readCookie(request, STATE_COOKIE)) {
    return page(400, PAGES.retry, [clearState]);
  }

  const found = await askGithub(deps.github, env, code, callbackUrl(request)).catch((error: unknown) => {
    console.error("github login failed", error instanceof Error ? error.message : error);
    return null;
  });
  if (found === null) return page(502, PAGES.githubError, [clearState]);
  const { user, membership } = found;
  if (membership === "outsider") return page(403, PAGES.outsider(env.GITHUB_ORG), [clearState]);

  await deps.saveMember(user, deps.now);
  const session: Session = { memberId: user.memberId, login: user.login, name: user.name, exp: deps.now + SESSION_MAX_AGE_S * 1000 };
  const value = await signSession(session, env.SESSION_SECRET);
  return redirect("/", [cookie(request, SESSION_COOKIE, value, SESSION_MAX_AGE_S, "/"), clearState]);
}

// 画面が開いたときと、つなぎ直す前に、ログインしているかを聞く。版の違う画面には、ログインしていても 401 を返し、読み直させる（shared/src/page.ts）。
export async function me(request: Request, env: AuthEnv, now: number): Promise<Response> {
  const session = await sessionOf(request, env.SESSION_SECRET, now);
  if (session === null || request.headers.get(PAGE_HEADER) !== PAGE) return Response.json({ org: env.GITHUB_ORG }, { status: 401 });
  return Response.json({ memberId: session.memberId, login: session.login, name: session.name });
}

export function logout(request: Request): Response {
  return new Response(null, { status: 204, headers: { "Set-Cookie": cookie(request, SESSION_COOKIE, "", 0, "/") } });
}

// code をトークンに替え、ログインした人と、Organization での立場を聞く。GitHub がどこかで断ったら null。
// トークンはここで使うだけで、どこにも残さない。
async function askGithub(
  github: GithubFetch,
  env: AuthEnv,
  code: string,
  redirectUri: string,
): Promise<{ user: GithubUser; membership: Membership } | null> {
  const token = await exchangeCode(github, {
    clientId: env.GITHUB_CLIENT_ID,
    clientSecret: env.GITHUB_CLIENT_SECRET,
    code,
    redirectUri,
  });
  if (token === null) return null;
  const user = await fetchUser(github, token);
  if (user === null) return null;
  const membership = await fetchMembership(github, token, env.GITHUB_ORG);
  return membership === null ? null : { user, membership };
}

// GitHub App に登録した戻り先（Callback URL）のどれかと同じでなければ、GitHub が断る。
// 手元では Vite が Host を変えずに取り次ぐので、ブラウザで開いた URL のオリジンになる。
function callbackUrl(request: Request): string {
  return `${new URL(request.url).origin}/auth/callback`;
}

function cookie(request: Request, name: string, value: string, maxAgeS: number, path: string): string {
  // http で開く手元とスマホでは Secure を付けない（付けるとブラウザが Cookie を捨てる）。
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Max-Age=${maxAgeS}; Path=${path}; HttpOnly; SameSite=Lax${secure}`;
}

function redirect(location: string, cookies: readonly string[]): Response {
  const headers = new Headers({ Location: location });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 302, headers });
}

type Page = { readonly message: string; readonly link: { readonly href: string; readonly text: string } };

const PAGES = {
  retry: {
    message: "ログインをやり直してください。",
    link: { href: "/auth/login", text: "GitHub でログイン" },
  },
  githubError: {
    message: "GitHub とのやり取りに失敗しました。少し待ってから、もう一度ログインしてください。",
    link: { href: "/auth/login", text: "GitHub でログイン" },
  },
  outsider: (org: string): Page => ({
    message:
      `nutmeg-online は、NUTMEG のメンバー（GitHub の Organization ${org} に入っている人）だけが入れます。` +
      `招待を受けたばかりなら、GitHub で招待を承認してから、もう一度ログインしてください。`,
    link: { href: "/", text: "はじめに戻る" },
  }),
} satisfies Record<string, Page | ((org: string) => Page)>;

function page(status: number, { message, link }: Page, cookies: readonly string[]): Response {
  const html =
    `<!doctype html><html lang="ja"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><title>nutmeg-online</title></head>` +
    `<body><p>${message}</p><p><a href="${link.href}">${link.text}</a></p></body></html>`;
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(html, { status, headers });
}

function randomState(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
