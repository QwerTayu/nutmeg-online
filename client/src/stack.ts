// 1 人の頭の上に出ている、吹き出しとスタンプを縦に積んだ列。大きさと位置は町の px。
export type TalkColumn = {
  readonly id: string;
  // 列が出た時刻（吹き出しとスタンプのうち、先に出た方）。先に出た列ほど、自分の頭の近くに残る。
  readonly at: number;
  readonly left: number;
  readonly right: number;
  // 列の下の端（名前の札のすぐ上）。列はここから上に height だけ伸びる。
  readonly bottom: number;
  readonly height: number;
};

// 近くにいる人の列が重ならないよう、出た順に置き、前に置いた列と重なる列は、その上に gap あけて上げる。
// 列ごとに、どれだけ上げるか（0 以上）を返す。下や横には動かさない。同じ時刻に出た列は id の順に置くので、どの画面でも同じに積む。
export function stackTalk(columns: readonly TalkColumn[], gap: number): Map<string, number> {
  const ordered = [...columns].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const placed: { left: number; right: number; top: number; bottom: number }[] = [];
  const lifts = new Map<string, number>();
  for (const column of ordered) {
    let bottom = column.bottom;
    // 重なった列の上に上げると、その列とはもう重ならない。上げるたびに下の端が上に動くので、置いた列の数より多くは回らない。
    for (;;) {
      const top = bottom - column.height;
      const hit = placed.find((p) => p.left < column.right && column.left < p.right && p.top < bottom && top < p.bottom);
      if (hit === undefined) break;
      bottom = hit.top - gap;
    }
    placed.push({ left: column.left, right: column.right, top: bottom - column.height, bottom });
    lifts.set(column.id, column.bottom - bottom);
  }
  return lifts;
}
