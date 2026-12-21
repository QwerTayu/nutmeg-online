import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { GuildConfig } from "@nutmeg/shared";
import { executeD1, sqlText } from "./local-d1.ts";

const [file, option, ...rest] = process.argv.slice(2);
if (!file || (option && option !== "--remote") || rest.length) throw new Error("pnpm guilds:set <ファイル> [--remote]");
const guilds: GuildConfig[] = JSON.parse(readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), file), "utf8"));
if (!Array.isArray(guilds) || !guilds.length) throw new Error("ギルドの一覧が空です");
const plots = new Set<number>();
const repos = new Set<string>();
const commands = ["DELETE FROM guild_repositories", "DELETE FROM guilds"];
for (const { plot, name, kind, color, members, repositories } of guilds) {
  if (!Number.isInteger(plot) || plot < 1 || plot > 9 || plots.has(plot) ||
      typeof name !== "string" || !name.trim() || /[\x00-\x1f]/.test(name) ||
      !["PJ","TM"].includes(kind) || typeof color !== "string" || !/^#[\da-f]{6}$/i.test(color) ||
      !Number.isSafeInteger(members) || members < 0 || !Array.isArray(repositories)) throw new Error("区画・名前・種類・色・人数・リポジトリの一覧を確かめてください");
  plots.add(plot);
  commands.push(`INSERT INTO guilds(plot,name,kind,color,members) VALUES(${plot},${sqlText(name)},${sqlText(kind)},${sqlText(color)},${members})`);
  for (const repo of repositories) {
    if (typeof repo !== "string" || !/^[\w-]+\/[\w.-]+$/.test(repo) || repos.has(repo.toLowerCase())) {
      throw new Error("リポジトリの名前か重複を確かめてください");
    }
    repos.add(repo.toLowerCase());
    commands.push(`INSERT INTO guild_repositories(repository,plot) VALUES(${sqlText(repo)},${plot})`);
  }
}
executeD1(commands.join("; "), option === "--remote");
console.log(`${plots.size} 区画にギルドを登録しました`);
