// 船の画面（client/loading/）に入れる、港と船の絵を描き直す。町の建物・船・配置（client/src の本物の作り方）を変えて、絵が古くなったときに使う。
//   node docs/design/loading/draw.mjs        全部
//   node docs/design/loading/draw.mjs ship   船だけ
// 全部を描く方は、今は途中で止まる。いくつかの形に分けて作る建物（図書館・市場・闘技場）と、大きな区画にまとめた丘を、town.mjs がまだ読めない。
// client/loading/pictures/*.webp を書き換える。数分かかる。WebP にまとめるところ（pack.py）は、uv で Pillow を使う。
// 空・海・星・波と、灯りがともる順は、ここではなく client/loading/inline.ts が作る。
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const out = mkdtempSync(join(tmpdir(), "loading-pictures-"));

// 町の作り方は TypeScript なので、node で読める 1 つのファイルにまとめる。
const client = createRequire(here("../../../client/package.json"));
const { build } = await import(pathToFileURL(client.resolve("vite")).href);
await build({
  root: here("../../../client"), configFile: false, publicDir: false, logLevel: "warn",
  build: { ssr: here("town-forms.ts"), outDir: join(out, "forms"), emptyOutDir: false, minify: false, rolldownOptions: { output: { entryFileNames: "town-forms.mjs" } } },
  ssr: { noExternal: true },
});

const draw = (script, options) => execFileSync(process.execPath, [here(script), JSON.stringify(options)], { stdio: "inherit", cwd: out, env: { ...process.env, TOWN_FORMS: pathToFileURL(join(out, "forms/town-forms.mjs")).href } });
if (process.argv[2] !== "ship") {
  // 手前の港と、奥の丘。遠さで大きくなり方を変えるので、別の絵にする。
  draw("harbour.mjs", { name: "near", part: "near", s: 1.25, ss: 4, reflect: 0, x0: -70, x1: 465, y0: 280, y1: 446, fade: 0.01 });
  draw("harbour.mjs", { name: "far", part: "far", s: 1, ss: 3, reflect: 0, flat: 1, trees: 0.4, fogN: 1300, fogF: 3700, x0: -190, x1: 580, y0: 170, y1: 400, fade: 110 });
  // 港の灯りと、水に映る灯り。手前の港に重ねる。
  draw("harbour.mjs", { name: "lit", part: "near", s: 1.5, ss: 3, reflect: 12, x0: -90, x1: 475, y0: 280, y1: 480, fade: 48 });
  draw("wake.mjs", { name: "wake" });
}
draw("ship.mjs", { name: "ship" });
execFileSync("uv", ["run", "--no-project", "--with", "pillow", "python3", here("pack.py"), out, here("../../../client/loading/pictures")], { stdio: "inherit" });
