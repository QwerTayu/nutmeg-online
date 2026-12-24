// 自動生成: scripts/make-design-tokens.ts が docs/design/tokens.json から作る。手で直さない。

/** 名前のある色。 */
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
  "pine-deep": "#152922",
  "mint": "#a6edb4",
  "accent-gold": "#f2c14e",
  "alert-red": "#e05a5a",
  "coral": "#e06666",
  "lamp": "#e89c4a",
  "jade": "#5cb88a",
  "azure": "#56a3d1",
  "violet": "#8d7bd4",
  "blossom": "#d972a6",
  "coral-soft": "#f09a8c",
  "board-wood": "#d9b07a",
  "board-ink": "#2a1d1c",
} as const;

export type PaletteName = keyof typeof PALETTE;

/** 色の用途。値は PALETTE の名前。画面の部品は、色の名前でなく用途で選ぶ。 */
export const COLOR_ROLES = {
  "surface-panel": "ink-dark",
  "surface-well": "ink-deep",
  "surface-raised": "ink-mid",
  "text": "cream-light",
  "text-muted": "cream-mid",
  "text-disabled": "ink-light",
  "accent": "accent-gold",
  "text-on-accent": "ink-deep",
  "focus": "sky-hi",
  "positive": "jade",
  "danger": "alert-red",
  "danger-text": "coral-soft",
  "bubble-bg": "cream-light",
  "bubble-text": "ink-deep",
  "nameplate-bg": "ink-deep",
  "nameplate-text": "cream-light",
  "nameplate-self": "accent-gold",
  "board-bg": "board-wood",
  "board-text": "board-ink",
  "board-mark": "roof-shade",
} as const satisfies Record<string, PaletteName>;

export type ColorRole = keyof typeof COLOR_ROLES;

/** 暗い → 明るい の 4 段。 */
export type Ramp = readonly [string, string, string, string];

/** ボクセルの素材。 */
export const MATERIAL_RAMPS = {
  "cream": ["#946b48", "#cca978", "#dfd6c3", "#f6f0e2"],
  "navy": ["#1e1c2a", "#2e2c3f", "#353d54", "#52607d"],
  "slate": ["#2e2c3f", "#353d54", "#52607d", "#7c7b94"],
  "sea": ["#353d54", "#52607d", "#4d94b8", "#8fd3e8"],
  "red": ["#4b2230", "#7d3038", "#c25547", "#e05a5a"],
  "green": ["#152922", "#284d3a", "#427545", "#6fa34e"],
  "leather": ["#3d2a2a", "#5c3e31", "#946b48", "#cca978"],
  "hide": ["#5c3e31", "#ad673e", "#d9965b", "#ead6ad"],
  "dark": ["#1e1c2a", "#2e2c3f", "#4a4861", "#7c7b94"],
  "gold": ["#946b48", "#cca978", "#f2c14e", "#f6f0e2"],
  "steel": ["#4a4861", "#7c7b94", "#dfd6c3", "#f6f0e2"],
  "deck": ["#7a5940", "#ae8a63", "#bf9b70", "#cca978"],
  "rope": ["#946b48", "#cca978", "#ead6ad", "#f6f0e2"],
  "stone": ["#5c3e31", "#946b48", "#cca978", "#ead6ad"],
  "grass": ["#284d3a", "#427545", "#6fa34e", "#a8c95e"],
  "soil": ["#5c3e31", "#946b48", "#cca978", "#ead6ad"],
  "timber": ["#3d2a2a", "#5c3e31", "#ad673e", "#d9965b"],
  "water": ["#353d54", "#4d94b8", "#8fd3e8", "#f6f0e2"],
  "board": ["#152922", "#284d3a", "#427545", "#a6edb4"],
  "violet": ["#4a4861", "#8d7bd4", "#d972a6", "#f6f0e2"],
  "rose": ["#8a4b45", "#c07a68", "#dfa38c", "#f0c9b2"],
  "ochre": ["#946b48", "#cf9a5a", "#e6be82", "#f4dcae"],
  "sage": ["#4a6a5c", "#86a08a", "#b3c4a6", "#dbe4c8"],
  "mist": ["#52607d", "#829db3", "#b0c9d2", "#dbe8e6"],
  "lime": ["#8b7d74", "#bfb09c", "#e2d8c4", "#faf4e6"],
  "bronze": ["#284d3a", "#3f7d6c", "#6fae95", "#a6d6bd"],
  "plum": ["#3d3352", "#64527f", "#8a76a8", "#bfaed2"],
  "pane": ["#353d54", "#466583", "#5f93b0", "#8fc3d6"],
  "glow": ["#e89c4a", "#f2c14e", "#ffd98a", "#f6f0e2"],
} as const satisfies Record<string, Ramp>;

/** 住人の肌。 */
export const SKIN_RAMPS = {
  "deep": ["#4a2c2a", "#6b4034", "#875440", "#a56c50"],
  "tan": ["#8a5340", "#b0714f", "#cf9068", "#e4ae84"],
  "fair": ["#b3765f", "#d69c7e", "#efc3a0", "#fadcbd"],
  "rose": ["#a8655a", "#cf8b77", "#eab096", "#f8cfb4"],
  "umber": ["#2e1c20", "#472c2a", "#633f35", "#7f5545"],
  "olive": ["#7a5538", "#a87c50", "#c99c6b", "#e0ba8a"],
} as const satisfies Record<string, Ramp>;

/** 住人の髪。 */
export const HAIR_RAMPS = {
  "ink": ["#1a1722", "#28232f", "#3b3341", "#574a55"],
  "flax": ["#8c6a45", "#b8925a", "#dcbf80", "#f1dfae"],
  "ginger": ["#6b2f27", "#9c4a2f", "#c96d3b", "#e59a5a"],
  "grizzle": ["#4a4652", "#6f6a76", "#9a949b", "#c4bdba"],
  "chestnut": ["#3a2224", "#5a3430", "#7d4c3c", "#a56d4f"],
  "tide": ["#28405c", "#3b6484", "#5590ad", "#8cc4d3"],
  "coral": ["#7d3f4c", "#b0606a", "#d98a88", "#f2b9ab"],
  "milk": ["#94807a", "#bfae9f", "#e0d3c0", "#f6f0e2"],
} as const satisfies Record<string, Ramp>;

/** 町の大きさの約束。voxelsPerTile は 1 マスのボクセルの数、personTiles は人の背のマスの数。 */
export const WORLD_SCALE = {
  "voxelsPerTile": 23,
  "personTiles": 1.4,
} as const;

/** 色の #rrggbb。 */
export function colorHex(name: PaletteName): string {
  return PALETTE[name];
}

/** 色の 0xRRGGBB の数。描画のライブラリの色の引数に渡す。 */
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
