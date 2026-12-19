// 自動生成: scripts/make-design-tokens.ts が docs/design/options/a-16-db32/palette.json から作る。手で直さない。

/** パレットの色。名前が #rrggbb の値になる。 */
export const PALETTE = {
  "ink-deep": "#1e1c2a",
  "ink-dark": "#2e2c3f",
  "ink-mid": "#4a4861",
  "ink-light": "#7c7b94",
  "cream-mid": "#dfd6c3",
  "cream-light": "#f6f0e2",
  "grass-hi": "#a8c95e",
  "grass-base": "#6fa34e",
  "grass-shade": "#427545",
  "foliage-deep": "#284d3a",
  "sand-hi": "#ead6ad",
  "sand-base": "#cca978",
  "earth-shade": "#946b48",
  "wood-deep": "#5c3e31",
  "wood-hi": "#d9965b",
  "wood-base": "#ad673e",
  "roof-base": "#c25547",
  "roof-shade": "#7d3038",
  "sky-hi": "#8fd3e8",
  "water-base": "#4d94b8",
  "slate-base": "#52607d",
  "slate-shade": "#353d54",
  "crt-bg": "#152922",
  "crt-text": "#a6edb4",
  "accent-gold": "#f2c14e",
  "alert-red": "#e05a5a",
  "reserved-1": "#e06666",
  "reserved-2": "#e89c4a",
  "reserved-3": "#5cb88a",
  "reserved-4": "#56a3d1",
  "reserved-5": "#8d7bd4",
  "reserved-6": "#d972a6",
} as const;

export type PaletteName = keyof typeof PALETTE;

/** 色の用途。値はパレットの色の名前。テーマを替えるときは、値だけを替える。 */
export const COLOR_ROLES = {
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
  "accent": "accent-gold",
  "danger": "alert-red",
} as const satisfies Record<string, PaletteName>;

export type ColorRole = keyof typeof COLOR_ROLES;

/** 大きさ（論理 px）。ワールドは tilePx の整数倍で表示し、文字と DOM の UI は 1 倍で置く。 */
export const LAYOUT = {
  "tilePx": 16,
  "worldScale": 3,
  "worldScaleCompact": 2,
  "compactMaxWidthPx": 359,
  "nineSlicePx": 24
} as const;

export const EFFECT = {
  "panelAlpha": 0.95,
  "nameplateAlpha": 0.85,
  "groundShadowAlpha": 0.3,
  "hardShadowAlpha": 0.45,
  "hardShadowOffsetPx": 4
} as const;

export const FONT = {
  "family": "\"DotGothic16\", \"Hiragino Kaku Gothic ProN\", \"BIZ UDGothic\", sans-serif",
  "controlPx": 16,
  "bodyPx": 14,
  "smallPx": 12
} as const;

/** パレットの色の #rrggbb。 */
export function colorHex(name: PaletteName): string {
  return PALETTE[name];
}

/** パレットの色の 0xRRGGBB の数。Phaser の色の引数に渡す。 */
export function colorNumber(name: PaletteName): number {
  return Number.parseInt(PALETTE[name].slice(1), 16);
}

/** 用途の色の #rrggbb。 */
export function roleHex(role: ColorRole): string {
  return PALETTE[COLOR_ROLES[role]];
}

/** 用途の色の 0xRRGGBB の数。 */
export function roleNumber(role: ColorRole): number {
  return colorNumber(COLOR_ROLES[role]);
}

/** 画面の幅（CSS px）から、ワールドの整数倍の拡大率を決める。 */
export function worldScaleFor(viewportWidthPx: number): number {
  return viewportWidthPx <= LAYOUT.compactMaxWidthPx ? LAYOUT.worldScaleCompact : LAYOUT.worldScale;
}
