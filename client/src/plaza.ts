import { FACILITY, type Facility, type NewsItem, type Workshop } from "@nutmeg/shared";

// 広場の鐘楼とモニターに出す文と数。2D（plaza-view.ts）と 3D（display3d/）の町で同じにする。

export const facilityLabel = ({ stage }: Pick<Facility, "stage">): string => `${FACILITY.name} ${stage}/${FACILITY.stages}`;

// 段と進み具合は、建っている途中だけ見せる。建ち終わったら、鐘楼は札ごと、工房は看板の棒を出さない。
export const facilityDone = ({ stage }: Pick<Facility, "stage">): boolean => stage >= FACILITY.stages;

// 次の段までの進み具合（0〜1）。
export const facilityFraction = ({ progress }: Facility): number => progress / FACILITY.cost;

// 工房の看板の棒（0〜1）。PJ の工房は 3 段で建ち終わる。TM の工房は育たない。棒を出さないときは undefined。
export function workshopFraction({ kind, stage, progress }: Pick<Workshop, "kind" | "stage" | "progress">): number | undefined {
  return kind === "PJ" && stage < 3 ? (stage - 1 + progress / 10) / 2 : undefined;
}

export const NO_NEWS = "速報はまだありません";
export const newsText = (item: NewsItem): string => `${timeOf(item.at)} ${item.text}`;

// 今日なら「12:34」、ほかの日なら「12/16 12:34」。
function timeOf(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString() ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}
