import type { MemberId } from "./protocol";

// 段階 6 の入室・退室の履歴の決まり（PLAN.md の決めたこと）。

// 出てからこれ以内（ちょうどを含む）に入り直したら、前の 1 回の続きにする。スマホの画面を消して戻るたびに、行が増えないように。
export const REENTER_WITHIN_MS = 2 * 60_000;
// 細かい時刻を見せる長さ。これより前に出た回は、人ごとの来た日数と合わせた時間にまとめ、細かい行は消す。
export const DETAIL_MS = 24 * 60 * 60_000;
// 日本時間は UTC より 9 時間進んでいる（夏時間はない）。
export const JST_OFFSET_MS = 9 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

// 町に来た 1 回。leftAt が null なら、まだいる。時刻はミリ秒。
export type Visit = { readonly enteredAt: number; readonly leftAt: number | null };

// 町の Durable Object が持つ 1 回。name は、入ったときの表示名。
export type VisitRow = Visit & { readonly id: number; readonly memberId: MemberId; readonly name: string };

// 細かい行を消してまとめた、人ごとの数字。lastDay は、日数に数えたいちばん新しい日付（jstDay）。
export type VisitTotals = { readonly memberId: MemberId; readonly days: number; readonly ms: number; readonly lastDay: number };

// 直近 24 時間に来た 1 人。履歴を頼んだ画面に送る。
export type Visitor = {
  readonly memberId: MemberId;
  readonly name: string;
  // 直近 24 時間に町にいた回。古い順。
  readonly visits: readonly Visit[];
  // これまでに来た日数（日本時間の日付で数える）と、町にいた時間の合計（ミリ秒）。直近 24 時間の分と、今いる回の今までの分も含む。
  readonly days: number;
  readonly totalMs: number;
};

// 町に入った人の記録をどうするか。forget は、記録を切っている人の行とまとめた数字を消す。
export type EnterPlan =
  | { readonly t: "stay" }
  | { readonly t: "reopen"; readonly id: number }
  | { readonly t: "open" }
  | { readonly t: "forget" };

type Sum = Pick<VisitTotals, "days" | "ms" | "lastDay">;
const NOTHING: Sum = { days: 0, ms: 0, lastDay: Number.NEGATIVE_INFINITY };

// 日本時間の日付の通し番号（1970-01-01 が 0）。
export function jstDay(at: number): number {
  return Math.floor((at + JST_OFFSET_MS) / DAY_MS);
}

// latest は、その人のいちばん新しい回。まだいる回があれば（ほかの画面に替わったときなど）、そのままにする。
// 出てから REENTER_WITHIN_MS 以内なら、その回の続きにする。record は、その人が記録を切っていないか。
export function planEnter(latest: Pick<VisitRow, "id" | "leftAt"> | null, now: number, record: boolean): EnterPlan {
  if (!record) return { t: "forget" };
  if (latest === null) return { t: "open" };
  if (latest.leftAt === null) return { t: "stay" };
  return now - latest.leftAt <= REENTER_WITHIN_MS ? { t: "reopen", id: latest.id } : { t: "open" };
}

// 出てから DETAIL_MS より前の回を、人ごとの数字に足す。返すのは、書き直す人の数字と、消す行の id。
// まとめた行は消えるので、何度呼んでも同じ回を 2 回数えない。日数は lastDay より後の日付だけを数える。
export function foldVisits(
  rows: readonly VisitRow[],
  totals: readonly VisitTotals[],
  now: number,
): { readonly totals: readonly VisitTotals[]; readonly folded: readonly number[] } {
  const old = rows.filter((row) => !recent(row, now));
  const saved = byMember(totals);
  const folded = [...byMemberInOrder(old)].map(([memberId, visits]) => ({
    memberId,
    ...addUp(saved.get(memberId) ?? NOTHING, visits, now),
  }));
  return { totals: folded, folded: old.map((row) => row.id) };
}

// 直近 24 時間に来た人。まだいる人を先に、あとは出た時刻の新しい順。日数と合わせた時間は、まとめた数字とまだまとめていない行を足す。
// まとめる前と後で、同じものを返す。
export function visitorsAt(rows: readonly VisitRow[], totals: readonly VisitTotals[], now: number): Visitor[] {
  const saved = byMember(totals);
  const visitors: Visitor[] = [];
  for (const [memberId, visits] of byMemberInOrder(rows)) {
    const shown = visits.filter((visit) => recent(visit, now));
    const latest = visits.at(-1);
    if (shown.length === 0 || latest === undefined) continue;
    const { days, ms } = addUp(saved.get(memberId) ?? NOTHING, visits, now);
    visitors.push({
      memberId,
      name: latest.name,
      visits: shown.map(({ enteredAt, leftAt }) => ({ enteredAt, leftAt })),
      days,
      totalMs: ms,
    });
  }
  const lastSeen = (visitor: Visitor) => visitor.visits.at(-1)?.leftAt ?? Number.POSITIVE_INFINITY;
  return visitors.sort(
    (a, b) => Math.sign(lastSeen(b) - lastSeen(a)) || a.name.localeCompare(b.name, "ja") || a.memberId.localeCompare(b.memberId),
  );
}

function recent(visit: Visit, now: number): boolean {
  return visit.leftAt === null || visit.leftAt > now - DETAIL_MS;
}

// visits は古い順。日付をまたいだ回は、いた日付をどれも数える。まだいる回は now までいたとする。
function addUp(base: Sum, visits: readonly Visit[], now: number): Sum {
  let { days, ms, lastDay } = base;
  for (const { enteredAt, leftAt } of visits) {
    const end = leftAt ?? now;
    ms += end - enteredAt;
    const first = Math.max(jstDay(enteredAt), lastDay + 1);
    const last = jstDay(end);
    if (last >= first) {
      days += last - first + 1;
      lastDay = last;
    }
  }
  return { days, ms, lastDay };
}

function byMember(totals: readonly VisitTotals[]): Map<MemberId, VisitTotals> {
  return new Map(totals.map((total) => [total.memberId, total]));
}

function byMemberInOrder(rows: readonly VisitRow[]): Map<MemberId, VisitRow[]> {
  const grouped = new Map<MemberId, VisitRow[]>();
  for (const row of [...rows].sort((a, b) => a.enteredAt - b.enteredAt || a.id - b.id)) {
    const visits = grouped.get(row.memberId);
    if (visits === undefined) grouped.set(row.memberId, [row]);
    else visits.push(row);
  }
  return grouped;
}
