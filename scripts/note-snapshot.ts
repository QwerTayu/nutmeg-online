import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// NOTE.md の写しを、それを取り込んで PLAN.md か ADR.md を変えたコミットの ID の名前で notes/ に残す（AGENTS.md の流れ）。
// PLAN.md か ADR.md を変えてコミットしたあとに打つ。notes/ も NOTE.md も git に入れない。

const root = fileURLToPath(new URL("..", import.meta.url));
const note = new URL("../NOTE.md", import.meta.url);
const dir = new URL("../notes/", import.meta.url);
const SNAPSHOT = /^NOTE\.([0-9a-f]{7,40})\.md$/;
const PLANS = ["PLAN.md", "ADR.md"];

const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!existsSync(note)) stop("NOTE.md がない");
if (git("status", "--porcelain", "--", ...PLANS) !== "") {
  stop("PLAN.md か ADR.md にコミットしていない変更がある。先にコミットしてから打つ");
}
const changed = git("diff-tree", "--root", "--no-commit-id", "--name-only", "-r", "HEAD").split("\n");
if (!PLANS.some((file) => changed.includes(file))) {
  stop("直前のコミットは PLAN.md も ADR.md も変えていない。NOTE.md を取り込んで、どちらかを変えたコミットのあとに打つ");
}

const head = git("rev-parse", "--short=7", "HEAD");
const name = `NOTE.${head}.md`;
mkdirSync(dir, { recursive: true });
if (existsSync(new URL(name, dir))) stop(`notes/${name} はもうある`);

// いちばん新しい写しは、PLAN.md か ADR.md を変えたコミットを新しい順に見て、写しのある最初のもの。
const snapshots = new Map(
  readdirSync(dir).flatMap((file) => {
    const id = SNAPSHOT.exec(file)?.[1];
    return id === undefined ? [] : [[git("rev-parse", "--short=7", id), file] as const];
  }),
);
const latest = git("log", "--format=%h", "--abbrev=7", "--", ...PLANS)
  .split("\n")
  .map((id) => snapshots.get(id))
  .find((file) => file !== undefined);

if (latest !== undefined && readFileSync(new URL(latest, dir)).equals(readFileSync(note))) {
  console.log(`NOTE.md は notes/${latest} から変わっていないので、写さない`);
} else {
  copyFileSync(note, new URL(name, dir));
  console.log(`notes/${name} に写した（${git("log", "-1", "--format=%s", "HEAD")}）`);
}
