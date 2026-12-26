import { type MemberId, SAY_SHOWN_MS } from "@nutmeg/shared";

// 頭の上に名前を出すかと、押した（マウスを重ねた）アイコンがだれのものか。DOM も three.js も使わない計算だけを置く。
// 自分の名前はいつも出す。ほかの人は、ふだんは丸いアイコンだけを出し、次の間だけ名前の札にする:
// マウスを重ねている間、タップしてから TAP_SHOWN_MS の間、ひとことの吹き出しが出ている間。

export const TAP_SHOWN_MS = 4000;

// 札の見せ方。数が大きいほど手前に重ねる。asked は、マウスかタップで名前を見ようとした人。
export const LEVEL = { icon: 0, named: 1, asked: 2 } as const;
export type Level = (typeof LEVEL)[keyof typeof LEVEL];

export type Naming = {
  readonly you: MemberId | null;
  // マウスを重ねている人。
  readonly hovered: MemberId | null;
  // 最後にタップした人と、その時刻。
  readonly tapped: { readonly memberId: MemberId; readonly at: number } | undefined;
  readonly said: ReadonlyMap<MemberId, { readonly at: number }>;
};

export function levelOf(memberId: MemberId, { you, hovered, tapped, said }: Naming, now: number): Level {
  if (memberId === you) return LEVEL.named;
  if (memberId === hovered || (memberId === tapped?.memberId && now - tapped.at < TAP_SHOWN_MS)) return LEVEL.asked;
  const last = said.get(memberId);
  return last !== undefined && now - last.at < SAY_SHOWN_MS ? LEVEL.named : LEVEL.icon;
}

// 頭の上に出ているものの場所（CSS px）。左右の端が丸い、横に長い形。丸いアイコンでは、width を radius の 2 倍にする。
export type Badge = {
  readonly memberId: MemberId;
  // 真ん中。
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly radius: number;
  // 大きいほど手前。
  readonly order: number;
};

// (x, y) に見えている、いちばん手前の札かアイコンの人。
export function badgeAt(badges: readonly Badge[], x: number, y: number): MemberId | null {
  let front: Badge | undefined;
  for (const badge of badges) {
    const beside = Math.max(0, Math.abs(x - badge.x) - (badge.width / 2 - badge.radius));
    if (Math.hypot(beside, y - badge.y) <= badge.radius && badge.order > (front?.order ?? -Infinity)) front = badge;
  }
  return front?.memberId ?? null;
}
