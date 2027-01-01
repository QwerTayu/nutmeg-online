import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { DAYLIGHT, colorHex } from "../../shared/src/design-tokens";
import { CAME_KEY } from "../src/came-before";

// 町が見えるまで出しておく船の画面（screen.html・screen.css・screen.js と pictures/）を、1 つにまとめて index.html の <body> の頭に書き込む。
// 別のファイルにすると、それを読み終えるまで何も出ない。絵も data: の URL にして入れる。
// 空・海・星・波は、ここで作る。港と船の絵は pictures/ にあり、町の本物の形から docs/design/loading/draw.mjs が描く。

// 船と言葉を出し始めるまでと、町が見えなくても開けるまで（ms）。
const SHOW_MS = 300;
const LIMIT_MS = 20_000;

const read = (name: string) => readFileSync(new URL(name, import.meta.url));
const picture = (name: string) => `data:image/webp;base64,${read(`pictures/${name}.webp`).toString("base64")}`;
const fill = (text: string, values: Readonly<Record<string, string | number>>) => text.replace(/%([A-Z_]+)%/g, (_, name: string) => {
  const value = values[name];
  if (value === undefined) throw new Error(`船の画面の %${name}% を埋める値がない`);
  return String(value);
});

// 毎回同じ値になる乱数（0〜1）。
function dice(seed: number): () => number {
  return () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 0x1000000;
}
const round = (value: number) => Number(value.toFixed(1));

// 色 a と b を、t（0〜1）の割合で混ぜる。
function mix(a: string, b: string, t: number): string {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map(i => Math.round(at(a, i) * (1 - t) + at(b, i) * t).toString(16).padStart(2, "0")).join("")}`;
}
// colors を順に通る色を、ends で終わる帯に分けた、linear-gradient の中身。
function bands(colors: readonly string[], ends: readonly number[], unit: string): string {
  return ends.map((end, i) => {
    const at = (i / (ends.length - 1)) * (colors.length - 1), k = Math.min(colors.length - 2, Math.floor(at));
    return `${mix(colors[k]!, colors[k + 1]!, at - k)}${i > 0 ? " 0" : ""}${i < ends.length - 1 ? ` ${end}${unit}` : ""}`;
  }).join(",");
}

// 空と波の絵の幅。これを横にくり返す。
const WIDTH = 520;
const svg = (height: number, body: string) =>
  `data:image/svg+xml,${`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${WIDTH} ${height}' preserveAspectRatio='none' shape-rendering='crispEdges'>${body}</svg>`.replaceAll("#", "%23").replaceAll("<", "%3C").replaceAll(">", "%3E")}`;
const rect = (x: number, y: number, w: number, h: number) => `M${round(x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z`;
// 右の端をまたぐ物は、左の端にも描く。
const looped = (x: number, y: number, w: number, h: number) => rect(x, y, w, h) + (x + w > WIDTH ? rect(x - WIDTH, y, w, h) : "");

const NIGHT = DAYLIGHT.night, { top, mid, low } = NIGHT;
const DEEP = mix(top, mid, 0.35);
const SKY = bands([top, mix(top, mid, 0.5), mix(mid, low, 0.15), mix(mid, low, 0.55)], [9, 18, 27, 36, 45, 54, 63, 72, 81, 90, 100], "%");
const SEA = bands([mix(mid, low, 0.5), mid, mix(top, mid, 0.6), DEEP], [0.3, 0.62, 0.98, 1.38, 1.82, 2.3, 2.85, 3.45, 4.1, 9], "em");

function stars(random: () => number): string {
  const paths = ["", ""];
  for (let i = 0; i < 40; i++) {
    const size = random() < 0.25 ? 2 : 1.3, y = 4 + random() ** 1.4 * 200;
    paths[i % 3 === 0 ? 1 : 0] += rect(random() * (WIDTH - 4), y, size, size);
  }
  return svg(260, `<path fill='${NIGHT.sunC}' opacity='.75' d='${paths[0]}'/><path fill='${NIGHT.skyC}' opacity='.7' d='${paths[1]}'/>`);
}
// 波の筋。水平線から from〜to（1/100 em）のところに count 本。町の海の筋（横 21・奥 3 ボクセル）と同じ形が、手前ほど大きく見えるようにする。
// 水平線から y のところでは、1 ボクセルが y / 236 に見える。
function waves(random: () => number, from: number, to: number, count: number, seconds: number): string {
  const paths = ["", ""];
  for (let i = 0; i < count; i++) {
    const y = ((i + random()) / count) * (to - from - 5) + 1, below = y + from, width = (below / 236) * 21 * (0.8 + random() * 0.9);
    const dark = i % 3 === 0;
    paths[dark ? 1 : 0] += looped(random() * WIDTH, y, width * (dark ? 1.5 : 1), Math.max(1, (below * below * 3.6) / 273_500));
  }
  const image = svg(to - from, `<path fill='${NIGHT.skyC}' opacity='.3' d='${paths[0]}'/><path fill='${top}' opacity='.4' d='${paths[1]}'/>`);
  return `<div class="wave" style="top:calc(var(--y) + ${from / 100}em);height:${(to - from) / 100}em;animation-duration:${seconds}s;background-image:url(&quot;${image}&quot;)"></div>`;
}
// 灯りの絵（pictures/lamps.webp）の分け方。左の端・右の端（1/100 em）と、ともり始める進み具合。
const LIGHTS = [[200, 265, 0.06], [0, 200, 0.28], [265, 375, 0.5], [375, 515, 0.72]] as const;

export function loadingScreen(): string {
  const random = dice(7);
  const css = fill(String(read("screen.css")).replace(/\/\*[^]*?\*\//g, "").replace(/\s*\n\s*/g, ""), {
    SHOW: SHOW_MS, DEEP, SKY, SEA, STARS: stars(random), TEXT: colorHex("cream-light"),
    FAR: picture("far"), NEAR: picture("near"), LAMPS: picture("lamps"), SHIP: picture("ship"), WAKE: picture("wake"),
  });
  const html = fill(String(read("screen.html")).replace(/\s*\n\s*/g, ""), {
    LIGHTS: LIGHTS.map(([left, right, at]) => `<i style="--at:${at};--x:${-left / 100}em;left:${(left - 255) / 100}em;width:${(right - left) / 100}em"></i>`).join(""),
    FAR_WAVES: waves(random, 130, 165, 4, 90),
    NEAR_WAVES: waves(random, 165, 270, 11, 60) + waves(random, 270, 458, 13, 42) + waves(random, 508, 700, 8, 28),
  });
  const js = fill(String(read("screen.js")).replace(/^\s*\/\/.*\n/gm, ""), { SHOW: SHOW_MS, LIMIT: LIMIT_MS, CAME: CAME_KEY });
  return `<style>${css}</style>${html}<script>${js}</script>`;
}

export function inlineLoading(): Plugin {
  return {
    name: "inline-loading",
    // Vite がほかの <style> と <script> をまとめたあとに入れる。
    transformIndexHtml: { order: "post", handler: (html, context) => {
      if (context.path === "/lookout.html") return html;
      if (!html.includes("<body>")) throw new Error("index.html に <body> がなく、船の画面を入れられない");
      return html.replace("<body>", () => `<body>${loadingScreen()}`);
    } },
  };
}
