// 町を画面に描く大きさ。町の px は地図の絵の px で、1 マスが 32 px。

export const TILE_PX = 32;
// 1 マスを画面に描く大きさ（CSS px）。縦持ちのスマホ（幅 390 px）で約 9 マスが並び、指でタップしやすい。
export const TILE_CSS_PX = 44;
// 端末の px と CSS px の比の上限。これより細かい画面でも、canvas はこの倍までにして、描く手間を抑える。
const MAX_DEVICE_RATIO = 3;

// 端末の px が、CSS px の何倍か。canvas の中は、CSS の大きさのこの倍の細かさで描く。
export function deviceRatio(): number {
  return Math.min(window.devicePixelRatio || 1, MAX_DEVICE_RATIO);
}

// 町の 1 px を、canvas の何 px に描くか。カメラはこの倍率に寄せる。文字もこの細かさで描くと、高解像度の画面でもぼけない。
export function canvasPxPerTownPx(): number {
  return (TILE_CSS_PX / TILE_PX) * deviceRatio();
}
