import { type MemberId, githubMemberId, isRecord, parseJson } from "@nutmeg/shared";

// ログインのセッション。サーバーには持たず、署名した Cookie に入れる（PLAN.md の決めたこと）。
export type Session = {
  readonly memberId: MemberId;
  readonly login: string;
  // 画面に出す名前。GitHub の表示名、なければログイン名。
  readonly name: string;
  // 期限（ミリ秒の時刻）。過ぎた Cookie はないものとして扱う。
  readonly exp: number;
};

export const SESSION_COOKIE = "session";

// Cookie の値は、Session の JSON を base64url にし、それに HMAC-SHA256 で付けた署名を「.」でつないだもの。
export async function signSession(session: Session, secret: string): Promise<string> {
  const payload = toBase64url(new TextEncoder().encode(JSON.stringify(session)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(payload));
  return `${payload}.${toBase64url(new Uint8Array(signature))}`;
}

// 署名が合い、期限が切れていない Cookie の値だけを Session にする。それ以外は null（ログインしていない）。
export async function verifySession(value: string | null, secret: string, now: number): Promise<Session | null> {
  const [payload, signature, ...rest] = value?.split(".") ?? [];
  if (!secret || payload === undefined || signature === undefined || rest.length > 0) return null;
  const signatureBytes = fromBase64url(signature);
  const payloadBytes = fromBase64url(payload);
  if (signatureBytes === null || payloadBytes === null) return null;
  const signed = await crypto.subtle.verify("HMAC", await hmacKey(secret), signatureBytes, new TextEncoder().encode(payload));
  if (!signed) return null;
  const session = parseSession(parseJson(new TextDecoder().decode(payloadBytes)));
  return session !== null && session.exp > now ? session : null;
}

// リクエストの Cookie から、ログインした本人を読む。
export function sessionOf(request: Request, secret: string, now: number): Promise<Session | null> {
  return verifySession(readCookie(request, SESSION_COOKIE), secret, now);
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of request.headers.get("Cookie")?.split(";") ?? []) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

function parseSession(data: unknown): Session | null {
  if (!isRecord(data)) return null;
  const { memberId, login, name, exp } = data;
  const id = typeof memberId === "string" ? githubMemberId(Number(memberId)) : null;
  if (id === null || typeof login !== "string" || typeof name !== "string" || typeof exp !== "number") return null;
  return { memberId: id, login, name, exp };
}

function hmacKey(secret: string): Promise<CryptoKey> {
  if (!secret) throw new Error("SESSION_SECRET がない");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

function toBase64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}
