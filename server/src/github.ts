import { type MemberId, githubMemberId, isRecord } from "@nutmeg/shared";

// GitHub へのリクエストは、すべてこの形の関数を通す。本番は fetch で、テストでは GitHub の代わりをする関数に差し替える。
export type GithubFetch = (request: Request) => Promise<Response>;

export type GithubUser = {
  readonly memberId: MemberId;
  readonly login: string;
  // GitHub の表示名。決めていない人は、ログイン名。
  readonly name: string;
  readonly avatarUrl: string;
};

// Organization の中の立場。招待を受けたばかりで承認していない人（pending）は outsider。
export type Membership = "member" | "outsider";

const API = "https://api.github.com";
const API_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  // GitHub の API は User-Agent のないリクエストを断る。
  "User-Agent": "nutmeg-online",
};

// 認可の画面から戻ってきた code を、ログインした人のトークンに替える。断られたら null。
export async function exchangeCode(
  github: GithubFetch,
  params: { clientId: string; clientSecret: string; code: string; redirectUri: string },
): Promise<string | null> {
  const response = await github(
    new Request("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": API_HEADERS["User-Agent"] },
      body: JSON.stringify({
        client_id: params.clientId,
        client_secret: params.clientSecret,
        code: params.code,
        redirect_uri: params.redirectUri,
      }),
    }),
  );
  return response.ok ? parseAccessToken(await response.json()) : null;
}

export async function fetchUser(github: GithubFetch, token: string): Promise<GithubUser | null> {
  const response = await github(new Request(`${API}/user`, { headers: { ...API_HEADERS, Authorization: `Bearer ${token}` } }));
  return response.ok ? parseGithubUser(await response.json()) : null;
}

// GitHub App のユーザーのトークンで、Organization の Members を読む権限（read）があれば聞ける。
// https://docs.github.com/en/rest/orgs/members#get-an-organization-membership-for-the-authenticated-user
export async function fetchMembership(github: GithubFetch, token: string, org: string): Promise<Membership | null> {
  const response = await github(
    new Request(`${API}/user/memberships/orgs/${encodeURIComponent(org)}`, {
      headers: { ...API_HEADERS, Authorization: `Bearer ${token}` },
    }),
  );
  return parseMembership(response.status, response.status === 200 ? await response.json() : null);
}

// 断られたときも、GitHub は 200 で { error, error_description } を返す。
export function parseAccessToken(data: unknown): string | null {
  if (!isRecord(data)) return null;
  const { access_token: token } = data;
  return typeof token === "string" && token !== "" ? token : null;
}

export function parseGithubUser(data: unknown): GithubUser | null {
  if (!isRecord(data)) return null;
  const { id, login, name, avatar_url: avatarUrl } = data;
  const memberId = githubMemberId(id);
  if (memberId === null || typeof login !== "string" || login === "" || typeof avatarUrl !== "string") return null;
  return { memberId, login, name: typeof name === "string" && name.trim() !== "" ? name.trim() : login, avatarUrl };
}

// 200 で state が active なら member。404 は Organization と関わりがない人。
// それ以外（Organization が App を止めたときの 403、GitHub の不調など）は、分からないので null。
export function parseMembership(status: number, data: unknown): Membership | null {
  if (status === 404) return "outsider";
  if (status !== 200 || !isRecord(data) || typeof data.state !== "string") return null;
  return data.state === "active" ? "member" : "outsider";
}
