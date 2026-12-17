import { type MemberId, type VisitRow, type VisitTotals, type Visitor, foldVisits, githubMemberId, planEnter, visitorsAt } from "@nutmeg/shared";

type Row = { id: number; member_id: string; name: string; entered_at: number; left_at: number | null };
type TotalsRow = { member_id: string; days: number; ms: number; last_day: number };

// 入室・退室の履歴（PLAN.md の段階 6）。町の Durable Object の SQLite に、町に来た 1 回を 1 行ずつ持つ。
// 決まり（2 分以内の入り直し、24 時間でまとめる、日数の数え方）は shared/src/visits.ts にある。
export class VisitLog {
  private readonly storage: DurableObjectStorage;

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
    // left_at が NULL の行は、まだいる回。
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, member_id TEXT NOT NULL, name TEXT NOT NULL, entered_at INTEGER NOT NULL, left_at INTEGER)",
    );
    storage.sql.exec("CREATE INDEX IF NOT EXISTS visits_by_member ON visits (member_id, entered_at)");
    // まだいる回だけの索引。人がいる間 30 秒ごとの見回り（closeStrays）が、表の全部を読まずに済むように。
    storage.sql.exec("CREATE INDEX IF NOT EXISTS visits_open ON visits (member_id) WHERE left_at IS NULL");
    // 出てから 24 時間より前の回をまとめた、人ごとの来た日数と合わせた時間。last_day は、日数に数えたいちばん新しい日付（jstDay）。
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS visit_totals (member_id TEXT PRIMARY KEY, days INTEGER NOT NULL, ms INTEGER NOT NULL, last_day INTEGER NOT NULL)",
    );
  }

  // 町に入った（その人の初めの socket）。record は、その人が記録を切っていないか。切っていれば、その人の記録を消す。
  enter(memberId: MemberId, name: string, record: boolean, now: number): void {
    const { sql } = this.storage;
    const [latest] = sql
      .exec<Pick<Row, "id" | "left_at">>("SELECT id, left_at FROM visits WHERE member_id = ? ORDER BY entered_at DESC LIMIT 1", memberId)
      .toArray();
    const plan = planEnter(latest === undefined ? null : { id: latest.id, leftAt: latest.left_at }, now, record);
    switch (plan.t) {
      case "stay":
        return;
      case "reopen":
        sql.exec("UPDATE visits SET left_at = NULL, name = ? WHERE id = ?", name, plan.id);
        return;
      case "open":
        sql.exec("INSERT INTO visits (member_id, name, entered_at) VALUES (?, ?, ?)", memberId, name, now);
        return;
      case "forget":
        this.forget(memberId);
        return;
    }
  }

  // 町を出た（その人の socket がすべて閉じた）。
  leave(memberId: MemberId, now: number): void {
    this.storage.sql.exec("UPDATE visits SET left_at = ? WHERE member_id = ? AND left_at IS NULL", now, memberId);
  }

  forget(memberId: MemberId): void {
    this.storage.sql.exec("DELETE FROM visits WHERE member_id = ?", memberId);
    this.storage.sql.exec("DELETE FROM visit_totals WHERE member_id = ?", memberId);
  }

  // まだいる回なのに socket がない人を、now に出たことにする。Durable Object が立ち上がり直す（デプロイなど）と、
  // つないでいた socket は webSocketClose を呼ばずに消え、出た時刻が書かれないため。
  closeStrays(present: ReadonlySet<MemberId>, now: number): void {
    const open = this.storage.sql.exec<Pick<Row, "member_id">>("SELECT DISTINCT member_id FROM visits WHERE left_at IS NULL").toArray();
    for (const { member_id } of open) {
      const memberId = githubMemberId(Number(member_id));
      if (memberId !== null && !present.has(memberId)) this.leave(memberId, now);
    }
  }

  // 直近 24 時間に来た人。出てから 24 時間より前の回は、ここで人ごとの数字にまとめて消す。
  visitors(now: number): Visitor[] {
    const { sql } = this.storage;
    return this.storage.transactionSync(() => {
      const rows = sql.exec<Row>("SELECT id, member_id, name, entered_at, left_at FROM visits").toArray().flatMap(parseRow);
      const totals = sql.exec<TotalsRow>("SELECT member_id, days, ms, last_day FROM visit_totals").toArray().flatMap(parseTotals);
      const fold = foldVisits(rows, totals, now);
      for (const { memberId, days, ms, lastDay } of fold.totals) {
        sql.exec(
          `INSERT INTO visit_totals (member_id, days, ms, last_day) VALUES (?, ?, ?, ?)
           ON CONFLICT (member_id) DO UPDATE SET days = excluded.days, ms = excluded.ms, last_day = excluded.last_day`,
          memberId,
          days,
          ms,
          lastDay,
        );
      }
      for (const id of fold.folded) sql.exec("DELETE FROM visits WHERE id = ?", id);
      return visitorsAt(rows, totals, now);
    });
  }
}

function parseRow({ id, member_id, name, entered_at, left_at }: Row): VisitRow[] {
  const memberId = githubMemberId(Number(member_id));
  return memberId === null ? [] : [{ id, memberId, name, enteredAt: entered_at, leftAt: left_at }];
}

function parseTotals({ member_id, days, ms, last_day }: TotalsRow): VisitTotals[] {
  const memberId = githubMemberId(Number(member_id));
  return memberId === null ? [] : [{ memberId, days, ms, lastDay: last_day }];
}
