import { FACILITY, type Facility, type NewsItem } from "@nutmeg/shared";

// 広場の鐘楼とモニターに出す文と数。2D（plaza-view.ts）と 3D（display3d/）の町で同じにする。

export const facilityLabel = ({ stage }: Pick<Facility, "stage">): string => `${FACILITY.name} ${stage}/${FACILITY.stages}`;

// 次の段までの進み具合（0〜1）。建ち終わったら 1。
export function facilityFraction({ stage, progress }: Facility): number {
  return stage === FACILITY.stages ? 1 : progress / FACILITY.cost;
}

export const NO_NEWS = "速報はまだありません";
export const newsText = (item: NewsItem): string => `${timeOf(item.at)} ${item.text}`;

// 今日なら「12:34」、ほかの日なら「12/16 12:34」。
function timeOf(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString() ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}
