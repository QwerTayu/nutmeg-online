import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// デザイントークンを docs/design/tokens.json から作る。値と用途は JSON が正で、出力は手で直さない。
// 出力は 4 つ:
//   shared/src/design-tokens.ts      色・用途・素材の段・大きさ・時刻ごとの光の定数（町の描画と DOM の両方から使う）
//   client/src/design-tokens.css     DOM の CSS 変数
//   docs/design/voxel/tokens.css     同じ CSS 変数（見本はフォルダだけで配れるようにするため、写しを置く）
//   docs/design/voxel/src/palette.js 見本の素材の段と、時刻ごとの光
// `node make-design-tokens.ts --check` は、出力が今の JSON と合っているかだけを見る（書き換えない）。

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "docs/design/tokens.json");

type Ramps = Record<string, string[]>;
type Tokens = {
  color: Record<string, string>;
  role: Record<string, string>;
  overlay: { color: string; alpha: number };
  radius: Record<string, number>;
  space: Record<string, number>;
  font: Record<string, number>;
  "font-family": string;
  size: Record<string, number>;
  motion: Record<string, number>;
  shadow: Record<string, { y: number; blur: number; alpha: number }>;
  world: Record<string, number>;
  material: Ramps;
  skin: Ramps;
  hair: Ramps;
  daylight: Record<string, Record<string, unknown>>;
};

const HEADER = "自動生成: scripts/make-design-tokens.ts が docs/design/tokens.json から作る。手で直さない。";
const HEX = /^#[0-9a-f]{6}$/;

const tokens = JSON.parse(readFileSync(SOURCE, "utf8")) as Tokens;

function checkHex(where: string, hex: string): void {
  if (!HEX.test(hex)) throw new Error(`${where} の値 ${hex} が、小文字の #rrggbb でない`);
  if (hex === "#000000" || hex === "#ffffff") throw new Error(`${where} が純黒か純白（DIRECTION.md で禁止）`);
}

/** 色の名前を #rrggbb にする。素材の段だけは、名前のない色を #rrggbb で直に書ける。 */
function resolve(where: string, value: string, allowHex = false): string {
  if (allowHex && value.startsWith("#")) {
    checkHex(where, value);
    return value;
  }
  const hex = tokens.color[value];
  if (hex === undefined) throw new Error(`${where} の色 ${value} が、color に無い`);
  return hex;
}

function resolveRamps(kind: string, ramps: Ramps): Ramps {
  return Object.fromEntries(
    Object.entries(ramps).map(([name, steps]) => {
      if (steps.length !== 4) throw new Error(`${kind} の ${name} が 4 段でない`);
      return [name, steps.map((step) => resolve(`${kind} の ${name}`, step, true))];
    }),
  );
}

for (const [name, hex] of Object.entries(tokens.color)) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`色の名前 ${name} は、小文字とハイフンと数字だけにする`);
  checkHex(`色 ${name}`, hex);
}
for (const [role, color] of Object.entries(tokens.role)) resolve(`用途 ${role}`, color);
const materials = resolveRamps("素材", tokens.material);
const skins = resolveRamps("肌", tokens.skin);
const hairs = resolveRamps("髪", tokens.hair);

/** 名前と値の組を、1 行ずつの object の中身にする。 */
function entries(values: Record<string, unknown>): string[] {
  return Object.entries(values).map(([name, value]) => `  ${JSON.stringify(name)}: ${Array.isArray(value) ? `[${value.map((v) => JSON.stringify(v)).join(", ")}]` : JSON.stringify(value)},`);
}

function makeTs(): string {
  const ramps = (comment: string, name: string, values: Ramps): string[] => [`/** ${comment} */`, `export const ${name} = {`, ...entries(values), "} as const satisfies Record<string, Ramp>;", ""];
  return [
    `// ${HEADER}`,
    "",
    "/** 名前のある色。 */",
    "export const PALETTE = {",
    ...entries(tokens.color),
    "} as const;",
    "",
    "export type PaletteName = keyof typeof PALETTE;",
    "",
    "/** 色の用途。値は PALETTE の名前。画面の部品は、色の名前でなく用途で選ぶ。 */",
    "export const COLOR_ROLES = {",
    ...entries(tokens.role),
    "} as const satisfies Record<string, PaletteName>;",
    "",
    "export type ColorRole = keyof typeof COLOR_ROLES;",
    "",
    "/** 暗い → 明るい の 4 段。 */",
    "export type Ramp = readonly [string, string, string, string];",
    "",
    ...ramps("ボクセルの素材。", "MATERIAL_RAMPS", materials),
    ...ramps("住人の肌。", "SKIN_RAMPS", skins),
    ...ramps("住人の髪。", "HAIR_RAMPS", hairs),
    "/** 町の大きさの約束。voxelsPerTile は 1 マスのボクセルの数、personTiles は人の背のマスの数。 */",
    "export const WORLD_SCALE = {",
    ...entries(tokens.world),
    "} as const;",
    "",
    "/** 時刻ごとの光。空の上・中・下、太陽の向きと色、主の光、空と地面の照り返し、縁の光、窓と街灯、海、霧の始まりと終わり（見本の TIMES と同じ）。 */",
    "export const DAYLIGHT = {",
    ...entries(tokens.daylight),
    "} as const;",
    "",
    "/** 色の #rrggbb。 */",
    "export function colorHex(name: PaletteName): string {",
    "  return PALETTE[name];",
    "}",
    "",
    "/** 色の 0xRRGGBB の数。描画のライブラリの色の引数に渡す。 */",
    "export function colorNumber(name: PaletteName): number {",
    "  return Number.parseInt(PALETTE[name].slice(1), 16);",
    "}",
    "",
    "/** 用途の色の #rrggbb。 */",
    "export function roleHex(role: ColorRole): string {",
    "  return PALETTE[COLOR_ROLES[role]];",
    "}",
    "",
    "/** 用途の色の 0xRRGGBB の数。 */",
    "export function roleNumber(role: ColorRole): number {",
    "  return colorNumber(COLOR_ROLES[role]);",
    "}",
    "",
  ].join("\n");
}

function makeCss(): string {
  const channels = (color: string): string => {
    const n = Number.parseInt(resolve("半透明の色", color).slice(1), 16);
    return `${n >> 16} ${(n >> 8) & 255} ${n & 255}`;
  };
  const group = (title: string, prefix: string, values: Record<string, string | number>, unit = ""): string[] => [
    "",
    `  /* ${title} */`,
    ...Object.entries(values).map(([name, value]) => `  --nm-${prefix}-${name}: ${value}${unit};`),
  ];
  const { overlay } = tokens;
  return [
    `/* ${HEADER} */`,
    "",
    ":root {",
    ...group("色", "color", tokens.color).slice(1),
    ...group("色の用途", "role", Object.fromEntries(Object.entries(tokens.role).map(([role, color]) => [role, `var(--nm-color-${color})`]))),
    `  --nm-role-surface-overlay: rgb(${channels(overlay.color)} / ${overlay.alpha});`,
    ...group("角の丸み", "radius", tokens.radius, "px"),
    ...group("間隔", "space", tokens.space, "px"),
    ...group("文字", "font", tokens.font, "px"),
    `  --nm-font-family: ${tokens["font-family"]};`,
    ...group("押せる大きさ", "size", tokens.size, "px"),
    ...group("動きの長さ", "motion", tokens.motion, "ms"),
    ...group("影", "shadow", Object.fromEntries(Object.entries(tokens.shadow).map(([name, s]) => [name, `0 ${s.y}px ${s.blur}px rgb(${channels("ink-deep")} / ${s.alpha})`]))),
    "}",
    "",
  ].join("\n");
}

function makeSample(): string {
  const table = (name: string, values: Record<string, unknown>): string[] => [`export const ${name} = {`, ...entries(values), "};"];
  return [
    `// ${HEADER}`,
    "// 色の段は、暗い → 明るい の 4 段。",
    ...table("RAMPS", materials),
    ...table("SKINS", skins),
    ...table("HAIRS", hairs),
    "// 時刻ごとの光。空の上・中・下、太陽の向きと色、主の光、空と地面の照り返し、縁の光、窓と街灯、海、霧の始まりと終わり。",
    ...table("TIMES", tokens.daylight),
    "",
  ].join("\n");
}

const css = makeCss();
const outputs: readonly (readonly [string, string])[] = [
  ["shared/src/design-tokens.ts", makeTs()],
  ["client/src/design-tokens.css", css],
  ["docs/design/voxel/tokens.css", css],
  ["docs/design/voxel/src/palette.js", makeSample()],
].map(([path, text]) => [join(ROOT, path!), text!] as const);

if (process.argv.includes("--check")) {
  let stale = false;
  for (const [path, text] of outputs) {
    let current = "";
    try {
      current = readFileSync(path, "utf8");
    } catch {
      // 無いなら古い扱い。
    }
    if (current !== text) {
      console.error(`古い: ${relative(ROOT, path)}（pnpm design:tokens で作り直す）`);
      stale = true;
    }
  }
  if (stale) process.exit(1);
  console.log(`合っている: ${outputs.length} ファイル（${Object.keys(tokens.color).length} 色、素材 ${Object.keys(materials).length}）`);
} else {
  for (const [path, text] of outputs) {
    writeFileSync(path, text);
    console.log(`書いた: ${relative(ROOT, path)}`);
  }
}
