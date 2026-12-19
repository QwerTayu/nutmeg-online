import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// デザイントークンを、パレットの JSON（docs/design/options/a-16-db32/palette.json）から作る。
// 出力は 2 つ。shared/src/design-tokens.ts（Phaser と DOM の両方から使う定数）と、client/src/design-tokens.css（CSS 変数）。
// 色の値は JSON が正で、出力は手で直さない。用途と大きさと文字の決めは、docs/design/DIRECTION.md に従ってこのファイルに書く。
// `node make-design-tokens.ts --check` は、出力が今の JSON と合っているかだけを見る（書き換えない）。

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PALETTE_JSON = join(ROOT, "docs/design/options/a-16-db32/palette.json");
const OUT_TS = join(ROOT, "shared/src/design-tokens.ts");
const OUT_CSS = join(ROOT, "client/src/design-tokens.css");

type PaletteColor = { readonly name: string; readonly hex: string };

// 色の用途。左が用途の名前、右がパレットの色の名前。テーマを替えるときは、右だけを替える。
// reserved-1〜6 は、プレイヤー担当が使う（未定）ので、用途を割り当てない。
const ROLES = {
  "surface-panel": "ink-dark",
  "surface-panel-border": "ink-deep",
  "bevel-hi-dark": "ink-light",
  "bevel-lo-dark": "ink-mid",
  "button-bevel-hi": "cream-light",
  "button-bevel-lo": "sand-base",
  "button-bevel-lo-deep": "earth-shade",
  "disabled-bg": "ink-mid",
  "disabled-text": "ink-light",
  "input-bg": "cream-light",
  "input-text": "ink-deep",
  "text-on-dark": "cream-light",
  "text-on-light": "ink-deep",
  "text-muted": "ink-light",
  "bubble-bg": "cream-light",
  "bubble-border": "ink-deep",
  "bubble-shadow": "cream-mid",
  "nameplate-bg": "ink-deep",
  "nameplate-text": "cream-light",
  "nameplate-self-border": "accent-gold",
  "monitor-bg": "crt-bg",
  "monitor-text": "crt-text",
  "ground-shadow": "ink-deep",
  accent: "accent-gold",
  danger: "alert-red",
} as const;

// 大きさ。ワールドは 16px 基準の整数倍、文字と DOM の UI は 1 倍の整数グリッド（DIRECTION.md の 2）。
const LAYOUT = {
  tilePx: 16,
  worldScale: 3,
  worldScaleCompact: 2,
  compactMaxWidthPx: 359,
  nineSlicePx: 24,
} as const;

// 透明度と影。
const EFFECT = {
  panelAlpha: 0.95,
  nameplateAlpha: 0.85,
  groundShadowAlpha: 0.3,
  hardShadowAlpha: 0.45,
  hardShadowOffsetPx: 4,
} as const;

// 文字。DotGothic16 は SIL OFL 1.1。配信の仕方は別の変更で決める。
const FONT = {
  family: '"DotGothic16", "Hiragino Kaku Gothic ProN", "BIZ UDGothic", sans-serif',
  controlPx: 16,
  bodyPx: 14,
  smallPx: 12,
} as const;

const HEADER = "自動生成: scripts/make-design-tokens.ts が docs/design/options/a-16-db32/palette.json から作る。手で直さない。";

function readPalette(): PaletteColor[] {
  const json: unknown = JSON.parse(readFileSync(PALETTE_JSON, "utf8"));
  if (typeof json !== "object" || json === null || !("colors" in json) || !Array.isArray(json.colors)) {
    throw new Error("palette.json の形が違う: colors の配列が無い");
  }
  const colors: PaletteColor[] = json.colors.map((c: unknown) => {
    if (typeof c !== "object" || c === null || !("name" in c) || !("hex" in c) || typeof c.name !== "string" || typeof c.hex !== "string") {
      throw new Error("palette.json の色の形が違う: name と hex の文字が要る");
    }
    return { name: c.name, hex: c.hex.toLowerCase() };
  });
  const names = new Set<string>();
  for (const { name, hex } of colors) {
    if (!/^#[0-9a-f]{6}$/.test(hex)) throw new Error(`色 ${name} の値 ${hex} が #rrggbb でない`);
    if (hex === "#000000" || hex === "#ffffff") throw new Error(`色 ${name} が純黒か純白（DIRECTION.md で禁止）`);
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`色の名前 ${name} は、小文字とハイフンと数字だけにする`);
    if (names.has(name)) throw new Error(`色の名前 ${name} が重なっている`);
    names.add(name);
  }
  for (const [role, color] of Object.entries(ROLES)) {
    if (!names.has(color)) throw new Error(`用途 ${role} の色 ${color} が、パレットに無い`);
  }
  return colors;
}

function rgbOf(hex: string): [number, number, number] {
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

function makeTs(colors: readonly PaletteColor[]): string {
  const lines: string[] = [];
  lines.push(`// ${HEADER}`);
  lines.push("");
  lines.push("/** パレットの色。名前が #rrggbb の値になる。 */");
  lines.push("export const PALETTE = {");
  for (const { name, hex } of colors) lines.push(`  ${JSON.stringify(name)}: ${JSON.stringify(hex)},`);
  lines.push("} as const;");
  lines.push("");
  lines.push("export type PaletteName = keyof typeof PALETTE;");
  lines.push("");
  lines.push("/** 色の用途。値はパレットの色の名前。テーマを替えるときは、値だけを替える。 */");
  lines.push("export const COLOR_ROLES = {");
  for (const [role, color] of Object.entries(ROLES)) lines.push(`  ${JSON.stringify(role)}: ${JSON.stringify(color)},`);
  lines.push("} as const satisfies Record<string, PaletteName>;");
  lines.push("");
  lines.push("export type ColorRole = keyof typeof COLOR_ROLES;");
  lines.push("");
  lines.push("/** 大きさ（論理 px）。ワールドは tilePx の整数倍で表示し、文字と DOM の UI は 1 倍で置く。 */");
  lines.push(`export const LAYOUT = ${JSON.stringify(LAYOUT, null, 2)} as const;`);
  lines.push("");
  lines.push(`export const EFFECT = ${JSON.stringify(EFFECT, null, 2)} as const;`);
  lines.push("");
  lines.push(`export const FONT = ${JSON.stringify(FONT, null, 2)} as const;`);
  lines.push("");
  lines.push("/** パレットの色の #rrggbb。 */");
  lines.push("export function colorHex(name: PaletteName): string {");
  lines.push("  return PALETTE[name];");
  lines.push("}");
  lines.push("");
  lines.push("/** パレットの色の 0xRRGGBB の数。Phaser の色の引数に渡す。 */");
  lines.push("export function colorNumber(name: PaletteName): number {");
  lines.push("  return Number.parseInt(PALETTE[name].slice(1), 16);");
  lines.push("}");
  lines.push("");
  lines.push("/** 用途の色の #rrggbb。 */");
  lines.push("export function roleHex(role: ColorRole): string {");
  lines.push("  return PALETTE[COLOR_ROLES[role]];");
  lines.push("}");
  lines.push("");
  lines.push("/** 用途の色の 0xRRGGBB の数。 */");
  lines.push("export function roleNumber(role: ColorRole): number {");
  lines.push("  return colorNumber(COLOR_ROLES[role]);");
  lines.push("}");
  lines.push("");
  lines.push("/** 画面の幅（CSS px）から、ワールドの整数倍の拡大率を決める。 */");
  lines.push("export function worldScaleFor(viewportWidthPx: number): number {");
  lines.push("  return viewportWidthPx <= LAYOUT.compactMaxWidthPx ? LAYOUT.worldScaleCompact : LAYOUT.worldScale;");
  lines.push("}");
  lines.push("");
  return lines.join("\n");
}

function makeCss(colors: readonly PaletteColor[]): string {
  const ink = colors.find((c) => c.name === ROLES["surface-panel-border"]);
  if (!ink) throw new Error("surface-panel-border の色が無い");
  const [r, g, b] = rgbOf(ink.hex);
  const lines: string[] = [];
  lines.push(`/* ${HEADER} */`);
  lines.push("");
  lines.push(":root {");
  lines.push("  /* パレット */");
  for (const { name, hex } of colors) lines.push(`  --nm-color-${name}: ${hex};`);
  lines.push("");
  lines.push("  /* 色の用途 */");
  for (const [role, color] of Object.entries(ROLES)) lines.push(`  --nm-role-${role}: var(--nm-color-${color});`);
  lines.push("");
  lines.push("  /* 大きさ */");
  lines.push(`  --nm-tile: ${LAYOUT.tilePx}px;`);
  lines.push(`  --nm-world-scale: ${LAYOUT.worldScale};`);
  lines.push("  --nm-tile-css: calc(var(--nm-tile) * var(--nm-world-scale));");
  lines.push(`  --nm-nine-slice: ${LAYOUT.nineSlicePx}px;`);
  lines.push("");
  lines.push("  /* 透明度と影 */");
  lines.push(`  --nm-panel-alpha: ${EFFECT.panelAlpha};`);
  lines.push(`  --nm-nameplate-alpha: ${EFFECT.nameplateAlpha};`);
  lines.push(`  --nm-hard-shadow: 0 ${EFFECT.hardShadowOffsetPx}px 0 rgba(${r}, ${g}, ${b}, ${EFFECT.hardShadowAlpha});`);
  lines.push("");
  lines.push("  /* 文字 */");
  lines.push(`  --nm-font: ${FONT.family};`);
  lines.push(`  --nm-font-control: ${FONT.controlPx}px;`);
  lines.push(`  --nm-font-body: ${FONT.bodyPx}px;`);
  lines.push(`  --nm-font-small: ${FONT.smallPx}px;`);
  lines.push("}");
  lines.push("");
  lines.push("/* 極小の画面では、ワールドの拡大率を下げる（整数のまま）。 */");
  lines.push(`@media (max-width: ${LAYOUT.compactMaxWidthPx}px) {`);
  lines.push("  :root {");
  lines.push(`    --nm-world-scale: ${LAYOUT.worldScaleCompact};`);
  lines.push("  }");
  lines.push("}");
  lines.push("");
  return lines.join("\n");
}

const colors = readPalette();
const outputs: readonly (readonly [string, string])[] = [
  [OUT_TS, makeTs(colors)],
  [OUT_CSS, makeCss(colors)],
];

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
      console.error(`古い: ${path}（pnpm design:tokens で作り直す）`);
      stale = true;
    }
  }
  if (stale) process.exit(1);
  console.log(`合っている: ${outputs.length} ファイル（${colors.length} 色）`);
} else {
  for (const [path, text] of outputs) {
    writeFileSync(path, text);
    console.log(`書いた: ${path}`);
  }
}
