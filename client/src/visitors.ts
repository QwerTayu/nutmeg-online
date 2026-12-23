import { JST_OFFSET_MS, type Visit } from "@nutmeg/shared";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

// 日本時間の「09:05」。
export function jstClock(at: number): string {
  const date = new Date(at + JST_OFFSET_MS);
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

const DAY_MS = 24 * HOUR_MS;

// 日本時間で、何日目か。
function jstDay(at: number): number {
  return Math.floor((at + JST_OFFSET_MS) / DAY_MS);
}

// now から見た at の日。今日・きのう、それより前は「12/17」。
export function dayLabel(at: number, now: number): string {
  const ago = jstDay(now) - jstDay(at);
  if (ago === 0) return "今日";
  if (ago === 1) return "きのう";
  const date = new Date(at + JST_OFFSET_MS);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

// 来た 1 回の「09:05〜10:40」。まだいる回は「09:05〜いる」。今日でない回は、来た時刻の前に「きのう」などを付ける。
// 日をまたいだ回は、帰った時刻の前にも日を付ける（「きのう 23:30〜今日 00:20」）。
export function visitSpan({ enteredAt, leftAt }: Visit, now: number): string {
  const entered = (jstDay(enteredAt) === jstDay(now) ? "" : `${dayLabel(enteredAt, now)} `) + jstClock(enteredAt);
  if (leftAt === null) return `${entered}〜いる`;
  const left = jstDay(leftAt) === jstDay(enteredAt) ? jstClock(leftAt) : `${dayLabel(leftAt, now)} ${jstClock(leftAt)}`;
  return `${entered}〜${left}`;
}

// 「これまで 3 日・合わせて 5 時間」。1 時間に満たなければ分で出す。時間と分は切り捨てる。
export function visitTotal(days: number, totalMs: number): string {
  const time =
    totalMs < MINUTE_MS ? "1 分未満" : totalMs < HOUR_MS ? `${Math.floor(totalMs / MINUTE_MS)} 分` : `${Math.floor(totalMs / HOUR_MS)} 時間`;
  return `これまで ${days} 日・合わせて ${time}`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
