// 画面の上と下で、町に重なっている欄の高さ（CSS px）。上はつながり具合と「メニュー」の段と町にいる人の段、下は吹き出しを打つ欄。
// どちらも iPhone の切り欠きとホームのバーの分を含む。
export type Covered = { readonly top: number; readonly bottom: number };

// カメラの決め方。どちらも町の px。
export type Framing = {
  // Phaser の followOffset の y。カメラの真ん中は、追う丸からこれを引いたところになる。
  readonly followOffsetY: number;
  // カメラが映してよい範囲。町の上と下に、欄に隠れる分を足す。
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
};

// 自分の丸を、欄に隠れない範囲の真ん中に置く。町の端まで歩いても、端のマスが欄の下に隠れないよう、カメラが欄の分だけ外まで動けるようにする。
// town は町の大きさ（町の px）、cssPerTownPx は町の 1 px を何 CSS px に描くか。
export function framing(covered: Covered, town: { readonly width: number; readonly height: number }, cssPerTownPx: number): Framing {
  const top = covered.top / cssPerTownPx;
  const bottom = covered.bottom / cssPerTownPx;
  return {
    followOffsetY: (top - bottom) / 2,
    bounds: { x: 0, y: -top, width: town.width, height: town.height + top + bottom },
  };
}
