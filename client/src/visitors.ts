import { JST_OFFSET_MS, type Visit } from "@nutmeg/shared";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

// 日本時間の「09:05」。
export function jstClock(at: number): string {
  const date = new Date(at + JST_OFFSET_MS);
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

// 来た 1 回の「09:05〜10:40」。まだいる回は「09:05〜いる」。
export function visitSpan({ enteredAt, leftAt }: Visit): string {
  return `${jstClock(enteredAt)}〜${leftAt === null ? "いる" : jstClock(leftAt)}`;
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
