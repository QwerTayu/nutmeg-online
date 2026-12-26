import { type MemberId, OUTBOUND_MS, SHIP_SEATS, VOYAGE_MS, type Voyage } from "@nutmeg/shared";

// now に船で着いた人が乗る航海。last は、前の人が乗った航海（まだなければ null）。
// 船が港に泊まっていれば、この人を迎えに出る。まだ沖へ向かっていて空きがあれば、同じ船に乗る。
// もう戻り始めているか満員なら、乗れないので null。
export function board(last: Voyage | null, memberId: MemberId, now: number): Voyage | null {
  if (last === null || now >= last.sailedAt + VOYAGE_MS) return { sailedAt: now, riders: [memberId] };
  if (now >= last.sailedAt + OUTBOUND_MS || last.riders.length >= SHIP_SEATS) return null;
  return { ...last, riders: [...last.riders, memberId] };
}
