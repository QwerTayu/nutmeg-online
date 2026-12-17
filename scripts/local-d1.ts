import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// 手元の D1（server/.wrangler/state）に SQL を打ち、文ごとの結果の行を返す。wrangler dev を動かしたままで打てる。
// 値は SQL の中に書くので、ここに渡す値は、スクリプトが作った数か、形を確かめた文字列だけにする。
export function localD1(sql: string): unknown[][] {
  const out = execFileSync(
    fileURLToPath(new URL("../server/node_modules/.bin/wrangler", import.meta.url)),
    ["d1", "execute", "nutmeg-online", "--local", "--json", "--command", sql],
    { cwd: fileURLToPath(new URL("../server/", import.meta.url)), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return (JSON.parse(out) as { results: unknown[] }[]).map((statement) => statement.results);
}

// SQL の文字列に入れる値。' を 2 つに重ねる。
export function sqlText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
