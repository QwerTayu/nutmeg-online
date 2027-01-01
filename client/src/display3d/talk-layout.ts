import type { Covered, Size } from "../framing";
import type { Head } from "../people3d/people";
import { type TalkColumn, stackTalk } from "../stack";

// 頭の上の吹き出しとスタンプを、画面のどこに置くか（CSS px。町の canvas の左上が 0,0）。DOM を使わない計算だけを置く。
// 決まりは 2D の町（client/src/town-scene.ts・talk-view.ts）と同じ:
// 1 人の吹き出しとスタンプを 1 つの列にし（スタンプが上）、近くの人の列と重なれば、あとから出た列を上に積む。
// 吹き出しは、画面の横の端に収まるようにずらし、しっぽの先は話した人の真上のままにする。
// 3D の町では、上と下の欄に隠れないよう、列を縦にも収める。

// 吹き出しの角の丸みと、しっぽの高さ（底の幅の半分も同じ）。見本の .nm-bubble（docs/design/voxel/ui.css）と同じ値。
export const CORNER = 16;
export const TAIL = 8;
// 画面の端・欄との間。
const EDGE = 8;
// 名前の札としっぽの先、吹き出しとスタンプ、積んだ列どうしの間。
const PLATE_GAP = 2;
const STAMP_GAP = 2;
const TALK_GAP = 4;

// 画面に出すもの 1 つの大きさ（吹き出しの高さは、しっぽを含む）と、出た時刻。
export type Part = { readonly at: number; readonly width: number; readonly height: number };
export type Talk = { readonly id: string; readonly head: Head; readonly bubble: Part | null; readonly stamp: Part | null };
export type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

export type TalkSpot = {
  // 吹き出しの左の端。
  readonly left: number;
  // 吹き出しの、しっぽの先の y。
  readonly tip: number;
  // しっぽの先から、名前の札の上まで引く線の長さ。積んで上げていなければ 0。
  readonly stem: number;
  // スタンプの下の端の y。
  readonly stampBottom: number;
};

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// 自分の目線では、自分の頭が映らないので、自分のひとこととスタンプを、下の欄のすぐ上に出す。placeTalks に頭として渡す場所を返す。
// 横は、下の隅にあるもの（avoid。左下のボタンと右下の小さい地図）の間。間が widest より狭い画面では、小さい地図の左に寄せ、ボタンの上に積ませる。
export function ownHead(size: Size, covered: Covered, avoid: readonly Box[], widest: number): Head {
  const middle = size.width / 2;
  const left = Math.max(0, ...avoid.filter(box => box.right < middle).map(box => box.right)), right = Math.min(size.width, ...avoid.filter(box => box.left > middle).map(box => box.left));
  const x = right - left >= widest + 2 * EDGE ? (left + right) / 2 : right / 2, y = size.height - covered.bottom;
  return { x, y, top: y, onScreen: true };
}

// avoid は、吹き出しを隠すもの（右下の小さい地図など）の四角。先に置いた列として扱い、重なる列をその上に積む。
export function placeTalks(talks: readonly Talk[], size: Size, covered: Covered, avoid: readonly Box[]): Map<string, TalkSpot> {
  const lefts = new Map<string, number>();
  const columns = talks.map(({ id, head, bubble, stamp }): TalkColumn => {
    const sides: { left: number; right: number }[] = [];
    if (bubble !== null) {
      const half = bubble.width / 2;
      // しっぽが吹き出しの下から外れるほどはずらさない。
      const reach = Math.max(0, half - CORNER - TAIL);
      const shift = clamp(clamp(0, EDGE - (head.x - half), size.width - EDGE - (head.x + half)), -reach, reach);
      const left = head.x + shift - half;
      lefts.set(id, left);
      sides.push({ left, right: left + bubble.width });
    }
    if (stamp !== null) sides.push({ left: head.x - stamp.width / 2, right: head.x + stamp.width / 2 });
    const height = (bubble?.height ?? 0) + (stamp === null ? 0 : stamp.height + STAMP_GAP);
    return {
      id,
      at: Math.min(bubble?.at ?? Infinity, stamp?.at ?? Infinity),
      left: Math.min(...sides.map(side => side.left)),
      right: Math.max(...sides.map(side => side.right)),
      bottom: Math.min(Math.max(head.top - PLATE_GAP, covered.top + EDGE + height), size.height - covered.bottom - EDGE),
      height,
    };
  });
  const lifts = stackTalk([
    ...columns,
    ...avoid.map(({ left, right, top, bottom }, i) => ({ id: `avoid:${i}`, at: -Infinity, left, right, bottom, height: bottom - top })),
  ], TALK_GAP);
  return new Map(talks.map(({ id, head, bubble }, i) => {
    const tip = columns[i]!.bottom - lifts.get(id)!;
    return [id, {
      left: lefts.get(id) ?? head.x,
      tip,
      stem: Math.max(0, head.top - PLATE_GAP - tip),
      stampBottom: tip - (bubble?.height ?? 0) - STAMP_GAP,
    }];
  }));
}
