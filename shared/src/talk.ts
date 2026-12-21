// 段階 3 の吹き出しとスタンプ（PLAN.md の決めたこと）。
// 確かめるスクリプトとボットが node でじかに読むので、このファイルはほかのファイルを読み込まない。

// スタンプの一覧。パレットにはこの順に並ぶ。
// ここにない ID は、サーバーが断る。
export const STAMPS = {
  wave: { emoji: "👋", label: "やあ" },
  thumbsup: { emoji: "👍", label: "いいね" },
  clap: { emoji: "👏", label: "拍手" },
  laugh: { emoji: "😂", label: "わらう" },
  party: { emoji: "🎉", label: "おめでとう" },
  pray: { emoji: "🙏", label: "ありがとう" },
  thinking: { emoji: "🤔", label: "うーん" },
  sweat: { emoji: "😅", label: "あせる" },
  smile: { emoji: "😊", label: "にこにこ" },
  sad: { emoji: "😢", label: "かなしい" },
  surprised: { emoji: "😮", label: "びっくり" },
  sleepy: { emoji: "😴", label: "ねむい" },
  angry: { emoji: "😡", label: "おこ" },
  love: { emoji: "❤️", label: "すき" },
  fire: { emoji: "🔥", label: "すごい" },
  eyes: { emoji: "👀", label: "見てる" },
  sparkle: { emoji: "✨", label: "きらきら" },
  perfect: { emoji: "💯", label: "かんぺき" },
  strong: { emoji: "💪", label: "がんばる" },
  sorry: { emoji: "🙇", label: "ごめん" },
  coffee: { emoji: "☕", label: "休けい" },
  rocket: { emoji: "🚀", label: "リリース" },
  bug: { emoji: "🐛", label: "バグ" },
  done: { emoji: "✅", label: "できた" },
} as const satisfies Record<string, { readonly emoji: string; readonly label: string }>;

export type StampId = keyof typeof STAMPS;

export const STAMP_IDS = Object.keys(STAMPS) as StampId[];

export function isStampId(id: unknown): id is StampId {
  return typeof id === "string" && Object.hasOwn(STAMPS, id);
}

// 吹き出しの文の長さの上限（文字の数。サロゲートペアの絵文字も 1 字）。
export const MAX_SAY_LENGTH = 100;

// 吹き出しの文を整える。改行・タブ・制御文字・続いた空白は 1 つの空白にし、前後の空白は落とす。
// 整えたあとが空か、MAX_SAY_LENGTH 字を超えるなら null。
export function normalizeSay(raw: string): string | null {
  const text = raw.replace(/[\s\p{Cc}]+/gu, " ").trim();
  const length = [...text].length;
  return length > 0 && length <= MAX_SAY_LENGTH ? text : null;
}

// 吹き出しは SAY_SHOWN_MS、スタンプは STAMP_SHOWN_MS で消える。どちらも、サーバーが受けた時刻（at）から数える。
export const SAY_SHOWN_MS = 10_000;
export const STAMP_SHOWN_MS = 6000;

// 連投の上限。1 人あたり TALK_WINDOW_MS の間に TALK_LIMIT 回まで（吹き出しとスタンプを合わせて）。
export const TALK_LIMIT = 5;
export const TALK_WINDOW_MS = 10_000;

// 受け付けた時刻（古い順）。窓から出た時刻は、次に受け付けるときに落とす。
export type TalkLog = readonly number[];

// now に 1 回話してよいか。よければ、now を足した記録を返す。上限を超えるなら null（断った分は数えない）。
// サーバーは窓を TALK_WINDOW_MS で数える。画面は、届くまでの遅れの分だけ長い窓（windowMs）で数え、サーバーに捨てられる分を送らない。
export function admitTalk(log: TalkLog, now: number, windowMs = TALK_WINDOW_MS): TalkLog | null {
  const recent = log.filter((at) => now - at < windowMs);
  return recent.length < TALK_LIMIT ? [...recent, now] : null;
}

// 次に話せる時刻。今すぐ話せるなら now。
export function talkOpensAt(log: TalkLog, now: number, windowMs = TALK_WINDOW_MS): number {
  const recent = log.filter((at) => now - at < windowMs);
  const oldest = recent[recent.length - TALK_LIMIT];
  return oldest === undefined ? now : oldest + windowMs;
}
