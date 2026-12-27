// 画面の上と下で、町に重なっている欄の高さ（CSS px）。上はつながり具合と「メニュー」の段と町にいる人の段、下は吹き出しを打つ欄。
// どちらも iPhone の切り欠きとホームのバーの分を含む。
export type Covered = { readonly top: number; readonly bottom: number };

export type Size = { readonly width: number; readonly height: number };

// カメラの決め方。どちらも町の px で、マップの左上が 0,0。
export type Framing = {
  // Phaser の followOffset の y。カメラの真ん中は、追う丸からこれを引いたところになる。
  readonly followOffsetY: number;
  // カメラが映してよい範囲。マップの上と下に、欄に隠れる分を足す。
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
};

// 自分の丸を、欄に隠れない範囲の真ん中に置く。マップの端まで歩いても、端のマスが欄の下に隠れないよう、カメラが欄の分だけ外まで動けるようにする。
// 建物の中のように、マップが画面より小さいときは、カメラを動かさず、マップを欄に隠れない範囲の真ん中に置く。
// aside は、右下の小さい地図に隠れる幅（CSS px）。画面より広い部屋では、右の端の出口が小さい地図に隠れないよう、カメラがその分だけ右の外まで動ける。
// map はマップの大きさ（町の px）、cssPerTownPx は町の 1 px を何 CSS px に描くか、screen は町を描く canvas の大きさ（CSS px）。
export function framing(covered: Covered, map: Size, cssPerTownPx: number, screen: Size, aside = 0): Framing {
  const top = covered.top / cssPerTownPx;
  const bottom = covered.bottom / cssPerTownPx;
  const width = screen.width / cssPerTownPx;
  const height = screen.height / cssPerTownPx;
  const free = height - top - bottom;
  const narrow = map.width < width;
  const short = map.height < free;
  return {
    followOffsetY: (top - bottom) / 2,
    bounds: {
      x: narrow ? (map.width - width) / 2 : 0,
      y: short ? (map.height - free) / 2 - top : -top,
      width: narrow ? width : map.width + aside / cssPerTownPx,
      height: short ? height : map.height + top + bottom,
    },
  };
}

// 町の canvas の上と下に、HTML の欄が重なっている高さ（CSS px）。上は、つながり具合と「メニュー」の段と、町にいる人の段。
export function coveredByBars(canvas: DOMRect): Covered {
  const rect = (id: string) => document.getElementById(id)?.getBoundingClientRect();
  const topRow = Math.max(...["status", "menu-button", "online"].map((id) => rect(id)?.bottom ?? canvas.top));
  const talk = document.getElementById("talk");
  const talkTop = talk === null || talk.hidden ? canvas.bottom : talk.getBoundingClientRect().top;
  return { top: Math.max(0, topRow - canvas.top), bottom: Math.max(0, canvas.bottom - talkTop) };
}

// 右下の小さい地図が、町の canvas の右の端から覆っている幅（CSS px）。出ていなければ 0。
export function coveredByMinimap(canvas: DOMRect): number {
  const rect = document.getElementById("minimap")?.getBoundingClientRect();
  return rect === undefined || rect.width === 0 ? 0 : Math.max(0, canvas.right - rect.left);
}
