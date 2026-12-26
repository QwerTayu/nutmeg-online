import { type MemberId, MOORED_MS, OUTBOUND_MS, type Presence, STEP_MS, type Voyage } from "@nutmeg/shared";

// 港の船の航海（@nutmeg/shared の Voyage）のうち、この画面で見せるものを決める。船と人の場所は client/src/ship.ts、3D の絵は client/src/display3d/arrival.ts。

// 船が着いてから、これより遅れて気づいたら（タブが裏に回っていたときなど）、もう知らせない（ms）。
const LATE_MS = 2000;

export class Harbor {
  // この画面で見せる、いちばん新しい航海。終わったものも、次の船が出るまで残る。
  voyage: Voyage | null = null;
  // その航海に乗ったあと、つなぎ直した人。もう船着場にいる。
  private readonly rejoined = new Set<MemberId>();
  private enteredAt = 0;
  // この画面で、自分の船旅が終わる時刻。描き始めるのが遅れると、ほかの人の画面より遅い（client/src/display3d/arrival.ts が書く）。
  // それより前に出た、自分の乗っていない船は、もう泊まっていることにして見せない。
  landedAt = -Infinity;
  // 着いたのを知らせ終えた航海の、出た時刻。
  private told: number | undefined;

  // 町に入った（つなぎ直したときも）。自分が乗っている船だけを見せ、ほかの人を迎えに出ている船は、泊まっていることにする。
  enter(voyage: Voyage | undefined, serverNow: number): void {
    this.voyage = voyage ?? null;
    this.rejoined.clear();
    this.enteredAt = serverNow;
  }

  // ほかの人が船に乗った。自分が町に入る前に出た船は、泊まっているところを見せているので、途中からは動かさない。
  // 自分がまだ船の上にいる間に出た船も見せない。覚え替えると、一緒に乗っている人が甲板から消える。
  join(voyage: Voyage): void {
    if (voyage.sailedAt !== this.voyage?.sailedAt) {
      if (voyage.sailedAt < Math.max(this.enteredAt, this.landedAt)) return;
      this.rejoined.clear();
    }
    this.voyage = voyage;
  }

  // ほかの人が、船に乗らずに町に入った。
  rejoin(memberId: MemberId): void {
    this.rejoined.add(memberId);
  }

  // その人が、まだ船の上にいるか。船に乗った人は、乗ったときから、降りるマスに立っている。歩き出すと、あとの時刻の道に替わる
  // （2D の町では、3D の船が着く前に歩き出せる）。そのときと、つなぎ直したときは、本当の場所に出す。
  aboard({ memberId, motion }: Presence): boolean {
    return this.voyage !== null && !this.rejoined.has(memberId) && motion.path.length === 1 && motion.startedAt < this.voyage.sailedAt + OUTBOUND_MS;
  }

  // 船が港に着いたときに 1 回だけ、乗ってきた人（自分のほかで、まだ町にいる人）の名前を返す。それまでとそのあとは、空。
  // 自分の船がまだ港に着いていなければ、着くまで待つ。見せない船の人は、知らせない。
  takeArrived(now: number, members: ReadonlyMap<MemberId, Presence>, you: MemberId | null): readonly string[] {
    if (this.voyage === null || this.voyage.sailedAt === this.told) return [];
    const { sailedAt, riders } = this.voyage, late = now - Math.max(sailedAt + MOORED_MS, this.landedAt - STEP_MS);
    if (sailedAt < this.landedAt && !riders.some(id => id === you)) return [];
    if (late < 0) return [];
    this.told = sailedAt;
    return late > LATE_MS ? [] : riders.flatMap(id => (id === you ? [] : members.get(id)?.name ?? []));
  }
}

// 画面の上に出す知らせ。
export function arrivalNews(names: readonly string[]): string {
  const who = names.length > 2 ? `${names[0]}さんたち ${names.length} 人` : names.map(name => `${name}さん`).join("と");
  return `${who}が船で着きました`;
}
