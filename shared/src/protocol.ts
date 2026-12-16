import { isRecord, parseJson } from "./json";
import type { Motion, Path, Tile } from "./motion";

export type MemberId = string & { readonly __brand: "MemberId" };

export type Presence = {
  readonly memberId: MemberId;
  readonly name: string;
  readonly motion: Motion;
};

export type ClientMessage =
  | { readonly t: "move"; readonly path: Path }
  | { readonly t: "say"; readonly text: string }
  | { readonly t: "stamp"; readonly id: string };

export type ServerMessage =
  | { readonly t: "snapshot"; readonly you: MemberId; readonly members: readonly Presence[]; readonly serverNow: number }
  | { readonly t: "joined"; readonly presence: Presence }
  | { readonly t: "left"; readonly memberId: MemberId }
  | { readonly t: "moved"; readonly memberId: MemberId; readonly motion: Motion }
  | { readonly t: "said"; readonly memberId: MemberId; readonly text: string; readonly at: number }
  | { readonly t: "stamped"; readonly memberId: MemberId; readonly stampId: string; readonly at: number };

export const MAX_SAY_LENGTH = 100;
const STAMP_ID = /^[a-z0-9-]{1,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 同じ ID でほかの画面がつないだとき、サーバーが古い socket を閉じるコード。画面はこれで閉じられたら、つなぎ直さない。
export const CLOSE_REPLACED = 4000;

// MemberId を作るのはここだけ。段階 1 の GitHub のログインまでは、ブラウザが作って保つ UUID を本人の ID にする。
export function parseMemberId(raw: string | null): MemberId | null {
  return raw !== null && UUID.test(raw) ? (raw.toLowerCase() as MemberId) : null;
}

// MemberId は、GitHub のアカウントの数字の ID を 10 進で書いた文字列。webhook の活動の githubUserId と同じ人を指す。
// 呼ぶのは、ログインの Cookie を読むところと、GitHub の /user の応答を読むところだけ（server/src の session.ts と github.ts）。
export function githubMemberId(id: unknown): MemberId | null {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? (String(id) as MemberId) : null;
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== "string") return null;
  const data = parseJson(raw);
  if (!isRecord(data)) return null;
  switch (data.t) {
    case "move": {
      const path = parsePath(data.path);
      return path ? { t: "move", path } : null;
    }
    case "say": {
      const { text } = data;
      if (typeof text !== "string") return null;
      const length = [...text].length;
      return length > 0 && length <= MAX_SAY_LENGTH ? { t: "say", text } : null;
    }
    case "stamp": {
      const { id } = data;
      return typeof id === "string" && STAMP_ID.test(id) ? { t: "stamp", id } : null;
    }
    default:
      return null;
  }
}

function parsePath(value: unknown): Path | null {
  if (!Array.isArray(value)) return null;
  const tiles: Tile[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const { x, y } = item;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isInteger(x) || !Number.isInteger(y)) return null;
    tiles.push({ x, y });
  }
  const [first, ...rest] = tiles;
  return first ? [first, ...rest] : null;
}
