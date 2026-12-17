import { createHmac, randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";

// ログインの Cookie の名前（server/src/session.ts の SESSION_COOKIE と同じ）。
export const SESSION_COOKIE = "session";
const DAY_MS = 24 * 60 * 60 * 1000;

export type FakeMember = { readonly memberId: string; readonly login: string; readonly name: string };

// 走らせるたびに新しくする仮のメンバーの ID。町の Durable Object は ID ごとに最後のマスを覚えているので、
// 同じ ID だと前に走らせたときのマスから始まる。今の GitHub の ID よりずっと大きい数にして、本物の人と重ならないようにする。
export function freshMemberId(): string {
  return String(randomInt(10 ** 12, 10 ** 13));
}

// 手元の wrangler dev でだけ、この Cookie で別の町を選べる（server/src/index.ts の townName）。
// 確かめるスクリプトが、手元の町の時計塔を建て終えてしまわないように、走らせるたびに新しい町で確かめる。
export const DEV_TOWN_COOKIE = "dev_town";

export function freshTown(): string {
  return `check-${randomBytes(8).toString("hex")}`;
}

// server/.dev.vars の値を読む。確かめるスクリプトは、読んだ値を表に出さない。
export function devVar(name: string): string {
  const devVars = readFileSync(new URL("../server/.dev.vars", import.meta.url), "utf8");
  const value = devVars.match(new RegExp(`^${name}=(.+)$`, "m"))?.[1]?.trim();
  if (!value) throw new Error(`server/.dev.vars に ${name} がない（README の手順で作る）`);
  return value;
}

// 手元の SESSION_SECRET で、ログインしたときと同じ形の Cookie の値を作る。GitHub を通らずに、仮のメンバーとして町に入るのに使う。
// 形は server/src/session.ts の signSession と同じ: 中身の JSON を base64url にし、それに HMAC-SHA256 で付けた署名を「.」でつなぐ。
// サーバーのコードを借りずに作るので、形が食い違えば、確かめるスクリプトが落ちる。
export function signedSession(
  member: FakeMember,
  { secret = devVar("SESSION_SECRET"), exp = Date.now() + DAY_MS }: { secret?: string; exp?: number } = {},
): string {
  const payload = Buffer.from(JSON.stringify({ ...member, exp })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}
