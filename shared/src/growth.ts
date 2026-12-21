import type { ActivityKind } from "./activity";

// 段階 4 の、活動が町を育てる決まり（PLAN.md の決めたこと）。量はどれも仮の値で、ここの表を書き換えれば変えられる。
// 確かめるスクリプトが node でじかに読むので、このファイルは値を import しない。

// 活動 1 件で町に届く資源の量。
export const RESOURCES: Readonly<Record<ActivityKind, number>> = {
  push: 1,
  pull_request_review: 2,
  pull_request_merged: 5,
};

// 広場の設備。1 段に cost の資源を積み、stages 段で建ち終わる。建ち終わったら、それ以上は積まない。
export const FACILITY = { name: "鐘楼", stages: 5, cost: 10 } as const;

// 町の Durable Object が持つ、最近の速報の数。snapshot にはこれだけ入れる。
export const NEWS_KEPT = 10;

// 設備の進み具合。stage は建った段の数（0〜stages）、progress は次の段に積んだ資源（建ち終わったら 0）。
export type Facility = { readonly stage: number; readonly progress: number };

// 速報。id は町の Durable Object が振る番号。at は町に届いた時刻。
export type NewsItem = { readonly id: number; readonly at: number; readonly text: string };

export type Guild = { plot: number; name: string; kind: "PJ" | "TM"; color: string; members: number };
export type GuildConfig = Guild & { repositories: string[] };
export type Workshop = Guild & Facility & { built: number };

export function workshopAt(guild: Guild, resources: number): Workshop {
  const built = guild.kind === "PJ" ? Math.min(resources, 20) : 0;
  return { ...guild, built, stage: 1 + Math.floor(built / 10), progress: built % 10 };
}

// Worker が D1 の activities に書き、町に渡す活動。
export type CountedActivity = {
  // 配達の ID と、その配達の何件目か（`${delivery_id}#${ordinal}`）。D1 の行の番号は、行を消すと振り直されるので鍵にしない。
  readonly key: string;
  // 活動した人の表示名（D1 の members の name）。
  readonly name: string;
  readonly kind: ActivityKind;
  readonly amount: number;
  readonly plot?: number;
};

// 活動 1 件で町が育ったこと。町にいる全員に流す。
// headline は、画面の上にも出す速報か（PR のマージと、段が建ったとき）。モニターには、headline でない速報も出す。
export type Grew = { readonly workshops: Workshop[]; readonly facility: Facility; readonly news: NewsItem; readonly headline: boolean };

// growTown が返す、活動 1 件ぶんの育ち方。速報の番号は、町が保存するときに振る。
export type GrowthStep = {
  readonly key: string;
  readonly facility: Facility;
  readonly news: Omit<NewsItem, "id">;
  readonly headline: boolean;
};

const FULL = FACILITY.stages * FACILITY.cost;
// 速報に出す名前の長さの上限（字）。
const NAME_MAX = 20;

// built は、設備にこれまで積んだ資源の合計（0〜stages × cost）。
export function facilityAt(built: number): Facility {
  const stage = Math.min(Math.floor(built / FACILITY.cost), FACILITY.stages);
  return { stage, progress: stage === FACILITY.stages ? 0 : built - stage * FACILITY.cost };
}

// 活動を、届いた順に設備に積む。counted にある活動と、同じ活動の 2 回目は積まない（GitHub が同じ配達を送り直したとき）。
// 建ち終わったあとの活動は、資源を積まずに速報だけを出す。push とレビューは、段が建たなければ画面の上に出さない（headline でない）。
export function growTown(
  built: number,
  activities: readonly CountedActivity[],
  counted: ReadonlySet<string>,
  now: number,
): { readonly built: number; readonly grew: readonly GrowthStep[] } {
  const seen = new Set(counted);
  const grew: GrowthStep[] = [];
  let total = built;
  for (const activity of activities) {
    if (seen.has(activity.key)) continue;
    seen.add(activity.key);
    const before = total;
    total = Math.min(total + activity.amount, FULL);
    const facility = facilityAt(total);
    grew.push({
      key: activity.key,
      facility,
      news: { at: now, text: newsText(activity, before, total) },
      headline: activity.kind === "pull_request_merged" || facility.stage > facilityAt(before).stage,
    });
  }
  return { built: total, grew };
}

const SUBJECTS: Readonly<Record<ActivityKind, (who: string) => { readonly going: string; readonly done: string }>> = {
  push: (who) => ({ going: `${who} さんが push し`, done: `${who} さんが push した` }),
  pull_request_review: (who) => ({ going: `${who} さんがレビューし`, done: `${who} さんがレビューした` }),
  pull_request_merged: (who) => ({ going: `${who} さんの PR がマージされ`, done: `${who} さんの PR がマージされた` }),
};

function newsText({ name, kind }: CountedActivity, before: number, after: number): string {
  const chars = [...name];
  const subject = SUBJECTS[kind](chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX).join("")}…` : name);
  const was = facilityAt(before);
  const now = facilityAt(after);
  if (after === before) return subject.done;
  if (now.stage === FACILITY.stages) return `${subject.going}、${FACILITY.name}ができあがった（${now.stage}/${FACILITY.stages}）`;
  if (now.stage > was.stage) {
    return `${subject.going}、${FACILITY.name}が ${now.stage - was.stage} 段建った（${now.stage}/${FACILITY.stages}）`;
  }
  return `${subject.going}、${FACILITY.name}に資源が ${after - before} 届いた（次の段まで ${now.progress}/${FACILITY.cost}）`;
}
