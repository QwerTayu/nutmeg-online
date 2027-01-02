import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// 手元の D1（server/.wrangler/state）に SQL を打ち、文ごとの結果の行を返す。wrangler dev を動かしたままで打てる。
// 値は SQL の中に書くので、ここに渡す値は、スクリプトが作った数か、形を確かめた文字列だけにする。
export function localD1(sql: string): unknown[][] {
  return executeD1(sql, false);
}

export function executeD1(sql: string, remote: boolean): unknown[][] {
  const out = execFileSync(
    fileURLToPath(new URL("../server/node_modules/.bin/wrangler", import.meta.url)),
    ["d1", "execute", "nutmeg-online", remote ? "--remote" : "--local", "--json", "--command", sql],
    { cwd: fileURLToPath(new URL("../server/", import.meta.url)), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return (JSON.parse(out) as { results: unknown[] }[]).map((statement) => statement.results);
}

// SQL の文字列に入れる値。' を 2 つに重ねる。
export function sqlText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

// 確かめるスクリプトが手元の D1 に足す仮のメンバー。id は dev-session.ts の freshMemberId で作る。
export type LocalMember = { readonly id: string; readonly login: string; readonly name: string };

// 初回の甲板で止まらないよう、姿を選んだ人として足す。活動と入退室の設定は初めのまま。
export function addMembers(members: readonly LocalMember[]): void {
  const now = Date.now();
  localD1(
    members
      .map(
        (m) =>
          `INSERT INTO members (github_id, login, name, avatar_url, first_seen_at, last_login_at, look) ` +
          `VALUES (${Number(m.id)}, ${sqlText(m.login)}, ${sqlText(m.name)}, '', ${now}, ${now}, '00000000000')`,
      )
      .join("; "),
  );
}

// 足したメンバーを、その人の活動の行と一緒に消す。
export function removeMembers(members: readonly LocalMember[]): void {
  const ids = members.map((m) => Number(m.id)).join(", ");
  localD1(`DELETE FROM activities WHERE member_id IN (${ids}); DELETE FROM members WHERE github_id IN (${ids})`);
}
