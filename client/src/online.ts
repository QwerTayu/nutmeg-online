import { type MemberId, type Presence, type Town, holds, positionAt, settle, tileOf } from "@nutmeg/shared";

// 上の段の「町にいる人」の一覧の 1 行。hue は丸の色の色相（0〜360）、area は今いる区画の名前。
export type OnlineRow = {
  readonly memberId: MemberId;
  readonly name: string;
  readonly bot?: true;
  readonly hue: number;
  readonly you: boolean;
  readonly area: string;
};

// 町にいる人を、自分を先に、あとは名前の順に並べる。区画は、今の時刻に丸が描かれているマップとマスで決める。建物の中にいる人は、その建物の区画。
// 場所が分からない人（建物がなくなった直後）の区画は空にする。
// 歩いている人は時刻とともに区画が変わるので、描くたびに呼び直す。
export function onlineRows(members: Iterable<Presence>, you: MemberId | null, now: number, town: Town): OnlineRow[] {
  const rows = [...members].map((presence): OnlineRow => {
    const { memberId, name } = presence;
    const { map, motion } = settle(town, presence, now);
    const at = tileOf(positionAt(motion, now));
    const area = town.maps.get(map)?.regions.find(r => holds(r, at))?.name ?? "";
    return { memberId, name, ...(presence.bot ? { bot: true } : {}), hue: avatarHue(memberId), you: memberId === you, area };
  });
  return rows.sort(
    (a, b) => Number(b.you) - Number(a.you) || a.name.localeCompare(b.name, "ja") || a.memberId.localeCompare(b.memberId),
  );
}

// 町にいる人（ボットを除く）の顔ぶれを表す文字。人が入ったり出たりしたときだけ変わる（歩いて区画が変わっても変わらない）。
export function membersKey(rows: readonly OnlineRow[]): string {
  return rows
    .filter((row) => !row.bot)
    .map((row) => row.memberId)
    .sort()
    .join(",");
}

// 1 行に並べる名前のうち、前から何人分を出せるか。widths は名前ごとの幅、available は並べられる幅、
// more は、出せなかった人数（「ほか 2 人」）を出す幅。全員が入れば全員を出し、入らなければ「ほか」の分を空けて入るだけ出す。
export function namesThatFit(widths: readonly number[], available: number, more: number): number {
  const total = widths.reduce((sum, w) => sum + w, 0);
  if (total <= available) return widths.length;
  let used = more;
  let fit = 0;
  for (const width of widths) {
    if (used + width > available) break;
    used += width;
    fit += 1;
  }
  return fit;
}

// 丸の色の色相。ID から決まるので、同じ人はどの画面でも、つなぎ直しても同じ色になる。彩度 65%・明るさ 60% で塗る。
export function avatarHue(memberId: MemberId): number {
  let hash = 0;
  for (const char of memberId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}
