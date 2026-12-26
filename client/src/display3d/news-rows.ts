import type { NewsItem } from "@nutmeg/shared";
import { NO_NEWS, newsText } from "../plaza";
import { wrapText } from "../wrap";

// 掲示板の 1 行。first は、速報の 1 行目か（行の頭に四角の印を付ける）。
export type Row = { readonly id: number | null; readonly text: string; readonly first: boolean };

// 速報を新しい順に、時刻と文を折り返して並べる。1 件もなければ、その旨の 1 行。2D のモニター（plaza-view.ts）と同じ中身。
export function newsRows(news: readonly NewsItem[], width: number, measure: (s: string) => number): Row[] {
  if (news.length === 0) return [{ id: null, text: NO_NEWS, first: false }];
  return [...news].reverse().flatMap(item => wrapText(newsText(item), width, measure).map((text, i) => ({ id: item.id, text, first: i === 0 })));
}
