import type { Facility, NewsItem } from "./growth";
import { isRecord, parseJson } from "./json";
import type { Motion, Path, Tile } from "./motion";
import { type StampId, isStampId, normalizeSay } from "./talk";
import type { Visitor } from "./visits";

export type MemberId = string & { readonly __brand: "MemberId" };

export type Presence = {
  readonly memberId: MemberId;
  readonly name: string;
  readonly motion: Motion;
};

export type ClientMessage =
  | { readonly t: "move"; readonly path: Path }
  | { readonly t: "say"; readonly text: string }
  | { readonly t: "stamp"; readonly id: StampId }
  // 町にいる人の一覧を開いたときに、今日来た人を頼む。返事の history は、頼んだ画面にだけ送る。
  | { readonly t: "history" };

export type ServerMessage =
  | {
      readonly t: "snapshot";
      readonly you: MemberId;
      readonly members: readonly Presence[];
      readonly serverNow: number;
      // 広場の設備の進み具合と、最近の速報（古い順、NEWS_KEPT 件まで）。
      readonly facility: Facility;
      readonly news: readonly NewsItem[];
    }
  // 活動 1 件で、設備が育ち、速報が出た。headline なら、画面の上にも速報を出す（PR のマージと、段が建ったとき）。
  | { readonly t: "grew"; readonly facility: Facility; readonly news: NewsItem; readonly headline: boolean }
  | { readonly t: "joined"; readonly presence: Presence }
  | { readonly t: "left"; readonly memberId: MemberId }
  | { readonly t: "moved"; readonly memberId: MemberId; readonly motion: Motion }
  | { readonly t: "said"; readonly memberId: MemberId; readonly text: string; readonly at: number }
  | { readonly t: "stamped"; readonly memberId: MemberId; readonly stampId: StampId; readonly at: number }
  // 直近 24 時間に来た人（記録を切った人は入らない）。
  | { readonly t: "history"; readonly visitors: readonly Visitor[] };

// 同じ ID でほかの画面がつないだとき、サーバーが古い socket を閉じるコード。画面はこれで閉じられたら、つなぎ直さない。
export const CLOSE_REPLACED = 4000;

// MemberId は、GitHub のアカウントの数字の ID を 10 進で書いた文字列。webhook の活動の githubUserId と同じ人を指す。
// MemberId を作るのはここだけで、呼ぶのは、ログインの Cookie を読むところと、GitHub の /user の応答を読むところと、
// 町の SQLite に書いた入室の記録を読むところだけ（server/src の session.ts と github.ts と visit-log.ts）。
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
      const text = typeof data.text === "string" ? normalizeSay(data.text) : null;
      return text === null ? null : { t: "say", text };
    }
    case "stamp":
      return isStampId(data.id) ? { t: "stamp", id: data.id } : null;
    case "history":
      return { t: "history" };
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
