// 決まった高さの窓（広場のモニター）に、それより高い中身を出すときの、ずらす量の決まり。
// 長さはどれも同じ単位（町の px）。offset は、中身を上にずらした量で、0 のとき中身のいちばん上（新しい速報）が見える。

// つまみが短くなりすぎて、見えなくならないように。
const MIN_THUMB = 0.15;

// いちばん下まで読んだときの offset。中身が窓に収まれば 0。
export function maxScroll(content: number, view: number): number {
  return Math.max(0, content - view);
}

export function clampScroll(offset: number, content: number, view: number): number {
  return Math.min(Math.max(0, offset), maxScroll(content, view));
}

// 中身の上に added の高さが足されたあとの offset。content は足したあとの高さ。
// いちばん上を見ていたら、上に足されたもの（新しい速報）を見せる。下の方を読んでいたら、読んでいたところが動かないよう、足された分だけずらす。
export function scrollAfterAddedAbove(offset: number, added: number, content: number, view: number): number {
  return clampScroll(offset <= 0 ? 0 : offset + added, content, view);
}

// 窓の右の端に出す棒のつまみ。top と height は、窓の高さを 1 とした割合。中身が窓に収まれば null。
export function scrollThumb(offset: number, content: number, view: number): { top: number; height: number } | null {
  const max = maxScroll(content, view);
  if (max <= 0) return null;
  const height = Math.max(view / content, MIN_THUMB);
  return { top: (clampScroll(offset, content, view) / max) * (1 - height), height };
}

// 窓の下の端より下に、まだ読んでいない中身があるか。
export function moreBelow(offset: number, content: number, view: number): boolean {
  return clampScroll(offset, content, view) < maxScroll(content, view);
}
