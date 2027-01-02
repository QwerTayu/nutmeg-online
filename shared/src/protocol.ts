import type { LookCode } from "./look";
import { onGrid, MAX_PATH_TILES } from "./motion";
import type { Workshop, Facility, NewsItem } from "./growth";
import { isRecord, parseJson } from "./json";
import type { Motion, Path, Placed, Point } from "./motion";
import { type StampId, isStampId, normalizeSay } from "./talk";
import type { Visitor } from "./visits";
import type { Voyage } from "./voyage";

export type MemberId = string & { readonly __brand: "MemberId" };

// 町にいる人。map と motion は、最後に受け付けた道を歩き出したマップと道。扉まで歩き終えていれば、settle で向こうのマップに移す。
export type Presence = Placed & {
  readonly look?: LookCode;
  readonly bot?: true;
  readonly memberId: MemberId;
  readonly name: string;
};

export type SpeechVoice = "mio" | "yamato";
export type ClientMessage =
  | { readonly t: "voice"; readonly seq: number; readonly request: Record<string, unknown> }
  | { readonly t: "clock"; readonly sentAt: number }
  // map は、画面が道を作ったマップ。今いるマップと違えば、サーバーは受けない。
  | { readonly t: "move"; readonly map: string; readonly path: Path; readonly decidedAt?: number }
  | { readonly t: "say"; readonly text: string; readonly voice?: SpeechVoice }
  | { readonly t: "stamp"; readonly id: StampId }
  // 町にいる人の一覧を開いたときに、今日来た人を頼む。返事の history は、頼んだ画面にだけ送る。
  | { readonly t: "history" };

export type ServerMessage =
  | { readonly t: "clock"; readonly sentAt: number; readonly serverNow: number }
  | {
      readonly t: "snapshot";
      readonly you: MemberId;
      readonly members: readonly Presence[];
      readonly serverNow: number;
      // 広場の設備の進み具合と、最近の速報（古い順、NEWS_KEPT 件まで）。
      readonly workshops: Workshop[];
      readonly facility: Facility;
      readonly news: readonly NewsItem[];
      // 船で着いた（初めて来たか、地図の配置が替わって保存した位置を捨てた）。画面は、船が入り江に入ってくるところから見せる。
      readonly byShip: boolean;
      // 船で着いた人が乗っている航海。船がもう戻り始めていたか、満員なら付けない（自分の画面でだけ、短い船旅を見せる）。
      readonly voyage?: Voyage;
    }
  // 活動 1 件で、設備が育ち、速報が出た。headline なら、画面の上にも速報を出す（PR のマージと、段が建ったとき）。
  | { readonly t: "workshops"; readonly workshops: Workshop[] }
  | { readonly t: "grew"; readonly workshops: Workshop[]; readonly facility: Facility; readonly news: NewsItem; readonly headline: boolean }
  // voyage は、この人が港の船に乗ったときだけ付ける。同じ船の、前に乗った人も入っている。
  | { readonly t: "dressed"; readonly memberId: MemberId; readonly look: LookCode }
  | { readonly t: "joined"; readonly presence: Presence; readonly voyage?: Voyage }
  | { readonly t: "left"; readonly memberId: MemberId }
  | { readonly t: "moved"; readonly decidedAt?: number; readonly memberId: MemberId; readonly map: Placed["map"]; readonly motion: Motion }
  | { readonly t: "said"; readonly voice: SpeechVoice; readonly memberId: MemberId; readonly text: string; readonly at: number }
  | { readonly t: "stamped"; readonly memberId: MemberId; readonly stampId: StampId; readonly at: number }
  // 直近 24 時間に来た人（記録を切った人は入らない）。
  | { readonly t: "history"; readonly visitors: readonly Visitor[] };

// 同じ ID でほかの画面がつないだとき、サーバーが古い socket を閉じるコード。画面はこれで閉じられたら、つなぎ直さない。
export const CLOSE_REPLACED = 4000;

// 人は GitHub の数字の ID、ボットは町だけが作る bot: で始まる ID。
export function botMemberId(name: string): MemberId {
  return `bot:${name}` as MemberId;
}

export function githubMemberId(id: unknown): MemberId | null {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? (String(id) as MemberId) : null;
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== "string") return null;
  const data = parseJson(raw);
  if (!isRecord(data)) return null;
  switch (data.t) {
    case "voice":
      return typeof data.seq === "number" ? { t: "voice", seq: data.seq, request: data } : null;
    case "clock":
      return typeof data.sentAt === "number" && Number.isSafeInteger(data.sentAt) ? { t: "clock", sentAt: data.sentAt } : null;
    case "move": {
      const path = parsePath(data.path);
      if (!path || typeof data.map !== "string") return null;
      const { decidedAt } = data;
      return { t: "move", map: data.map, path,
        ...(typeof decidedAt === "number" && Number.isFinite(decidedAt) ? { decidedAt } : {}) };
    }
    case "say": {
      const text = typeof data.text === "string" ? normalizeSay(data.text) : null;
      return text === null ? null : { t: "say", text, voice: data.voice === "yamato" ? "yamato" : "mio" };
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
  if (!Array.isArray(value) || value.length > MAX_PATH_TILES) return null;
  const points: Point[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const { x, y } = item;
    if (typeof x !== "number" || typeof y !== "number" || !onGrid({ x, y })) return null;
    points.push({ x, y });
  }
  const [first, ...rest] = points;
  return first ? [first, ...rest] : null;
}
