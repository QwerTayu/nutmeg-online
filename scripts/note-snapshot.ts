import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";

const note = new URL("../NOTE.md", import.meta.url);
const dir = new URL("../notes/", import.meta.url);
const SNAPSHOT = /^NOTE\.(\d{8}-\d{4})\.md$/;

if (!existsSync(note)) throw new Error("NOTE.md がない");
mkdirSync(dir, { recursive: true });

const latest = readdirSync(dir)
  .filter((name) => SNAPSHOT.test(name))
  .sort()
  .at(-1);
const current = readFileSync(note);
if (latest !== undefined && readFileSync(new URL(latest, dir)).equals(current)) {
  console.log(`変わっていないので写さない。最新の写しは notes/${latest}`);
} else {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const name = `NOTE.${stamp}.md`;
  copyFileSync(note, new URL(name, dir));
  console.log(`notes/${name} に写した`);
}
