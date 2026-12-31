// 見本（PR #11 の arena.js をもとにした外観案）を写したもの。
import type { PaletteName } from "@nutmeg/shared";
import { hash, type Rect } from "./arena-paint";

export const OUTSIDE_SIZE = 144;
const CX = 72,
  CY = 91,
  FLAT = 0.66; // 輪の中心と、斜めから見たときの縦のつぶれ
const RAD = Math.PI / 180;

export function arenaOutside(rect: Rect) {
  const cells = new Array<PaletteName>(OUTSIDE_SIZE * OUTSIDE_SIZE).fill("grass-base"),
    shade = new Uint8Array(OUTSIDE_SIZE * OUTSIDE_SIZE),
    wall = new Uint8Array(OUTSIDE_SIZE * OUTSIDE_SIZE);
  let building = 0;
  const set = (x: number, y: number, c: PaletteName) => {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x >= 0 && y >= 0 && x < OUTSIDE_SIZE && y < OUTSIDE_SIZE) {
      cells[y * OUTSIDE_SIZE + x] = c;
      shade[y * OUTSIDE_SIZE + x] = 0;
      wall[y * OUTSIDE_SIZE + x] = building;
    }
  };
  const block = (x: number, y: number, w: number, h: number, c: PaletteName) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, c);
  };
  const shadow = (x: number, y: number, w: number, h: number) => {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++)
        if (i >= 0 && j >= 0 && i < OUTSIDE_SIZE && j < OUTSIDE_SIZE) shade[j * OUTSIDE_SIZE + i] = 1;
  };
  const line = (x0: number, y0: number, x1: number, y1: number, w: number, c: PaletteName) => {
    const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
    for (let i = 0; i <= n; i++)
      block(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), w, 1, c);
  };
  // 輪の上の点: 角度（0 = 右、90 = 手前、180 = 左、270 = 奥）・半径・高さ
  const at = (deg: number, r: number, h: number): [number, number] => [
    CX + Math.cos(deg * RAD) * r,
    CY + Math.sin(deg * RAD) * r * FLAT - h,
  ];
  const inRing = (x: number, y: number, r: number, h: number) =>
    ((x + 0.5 - CX) / r) ** 2 + ((y + 0.5 - CY + h) / (r * FLAT)) ** 2 <= 1;

  // 芝生と敷石
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(hash(i, 1) * 142),
      y = Math.floor(hash(i, 2) * (i < 50 ? 40 : 142));
    if (Math.abs(x - 72) < 34 && y < 30) continue;
    block(x, y, 2, 1, hash(i, 3) < 0.5 ? "grass-hi" : "grass-shade");
  }
  for (let y = 38; y < 141; y++)
    for (let x = 3; x < 141; x++) {
      const ex = Math.min(x - 3, 140 - x),
        ey = Math.min(y - 38, 140 - y);
      if (ex + ey < 5 || (ex < 1 && hash(y >> 2, x, 4) < 0.4) || (ey < 1 && hash(x >> 2, y, 4) < 0.4))
        continue;
      const j = Math.floor((y - 38) / 11),
        i = Math.floor((x - 3) / 13),
        h = hash(i, j, 5);
      set(
        x,
        y,
        (y - 38) % 11 === 10 || (x - 3) % 13 === 12 ? "sand-base" : h < 0.3 ? "sand-hi" : "cream-mid",
      );
    }
  for (let y = 60; y < 141; y++)
    for (let x = 60; x < 142; x++) if (inRing(x - 6, y - 4, 64, 0)) shadow(x, y, 1, 1);
  for (let y = 40; y < 141; y++)
    for (let x = 4; x < 141; x++)
      if (inRing(x, y - 1, 65, 0)) {
        set(x, y, "earth-shade");
      }

  // 奥の足場（壁の向こう）
  const pole = (deg: number, h1: number) => {
    const [x, y] = at(deg, 66, 0),
      X = Math.round(x);
    block(X, Math.round(y - h1), 1, h1, "wood-hi");
    block(X + 1, Math.round(y - h1), 1, h1, "wood-deep");
  };
  const board = (a0: number, a1: number, r: number, h: number, thick = 2) => {
    for (let a = a0; a <= a1; a += 0.4) {
      const [x, y] = at(a, r, h);
      for (let q = 0; q < thick; q++) set(x, y + q, q === thick - 1 ? "wood-deep" : "board-wood");
    }
  };
  for (const a of [296, 311, 326, 341]) pole(a, 41);
  board(296, 352, 66, 38);
  board(296, 352, 66, 30);

  // 外壁の高さ。左の奥は仕上がり、右の奥から段々に欠け、手前は低い
  const height = (d: number) => {
    const a = ((d % 360) + 360) % 360;
    if (a >= 170 && a <= 318) return 31;
    if (a > 318) return a < 327 ? 27 : a < 335 ? 23 : a < 343 ? 25 : 19;
    if (a > 160) return 28;
    if (a > 152) return 23;
    if (a > 145) return 19;
    if (a > 138) return 21;
    if (a < 12) return 17;
    if (a < 24) return 14;
    return 16 + (hash(Math.floor(a / 7), 6) < 0.35 ? -2 : 0);
  };
  const OUTER = 63,
    INNER = 55,
    DECK = 15;

  building = 1;
  walls();
  seats();
  roof();
  building = 0;
  outlineAndFlags();
  rubble();
  crane();
  scaffold();
  gate();
  garden();
  paint();

  function walls() {
    // 奥の内側の壁: 柱とアーチ
    for (let a = 180; a < 360; a += 0.3) {
      const wallHeight = height(a),
        u = ((((a - 180) / 15) % 1) + 1) % 1,
        [x, y] = at(a, INNER, 0);
      for (let h = DECK; h <= wallHeight; h++) {
        const top = 26 - (Math.abs(u - 0.5) > 0.2 ? 2 : 0),
          open = Math.abs(u - 0.5) < 0.31 && h < top;
        let color: PaletteName = u > 0.86 ? "sand-base" : "cream-mid";
        if (open) {
          const edge = h === 17 || Math.floor(a / 1.5) % 2;
          color = h >= 18 ? "foliage-deep" : edge ? "cream-light" : "sand-base";
        } else if (Math.abs(u - 0.5) < 0.38 && h < top + 1) color = "wood-base";
        set(x, y - h, color);
      }
    }
    // 壁の上の面と、外の面
    const order = [];
    for (let a = 0; a < 360; a += 0.3) order.push(a);
    order.sort((p, q) => Math.sin(p * RAD) - Math.sin(q * RAD));
    for (const a of order) {
      const wallHeight = height(a),
        low = Math.sin(a * RAD) > -0.35;
      if (low) {
        const [x, y] = at(a, OUTER, 0),
          u = (((a / 11.25) % 1) + 1) % 1,
          right = Math.cos(a * RAD) > 0;
        for (let h = 0; h <= wallHeight; h++) {
          const pillar = u < 0.34,
            arch = Math.abs(u - 0.67) < 0.24 && h < 12 - (Math.abs(u - 0.67) > 0.15 ? 2 : 0);
          let color: PaletteName = "sand-base";
          if (h > wallHeight - 2) color = "cream-light";
          else if (wallHeight > 20 && h === 16) color = "cream-light";
          else if (h >= 2 && !(wallHeight > 20 && h === 15)) {
            if (pillar) color = u >= 0.24 ? "earth-shade" : right ? "cream-mid" : "cream-light";
            else if (arch) color = "earth-shade";
            else if (wallHeight > 24 && h > 18 && h < 27 && Math.abs(u - 0.67) < 0.2) color = "wood-deep";
          }
          set(x, y - h, color);
        }
      }
      for (let r = INNER; r <= OUTER; r += 0.4) {
        const [x, y] = at(a, r, wallHeight);
        let color: PaletteName = "cream-mid";
        if (r > OUTER - 1.2) color = "cream-light";
        else if (wallHeight < 26 && a % 9 < 0.9) color = "sand-base";
        else if (r < INNER + 1.2) color = wallHeight < 26 ? "earth-shade" : "sand-base";
        set(x, y, color);
      }
    }
  }

  function seats() {
    // 段々の客席と床（輪の中だけ）
    const tiers = [
      [INNER, DECK, "cream-light"],
      [50, 11, "cream-mid"],
      [44, 7.4, "sand-hi"],
      [38, 3.8, "board-wood"],
      [32, 0, "sand-hi"],
    ] as const;
    for (let y = 38; y < 120; y++)
      for (let x = 14; x < 130; x++) {
        let previousHeight: number = DECK;
        for (const [k, [r, h, seat]] of tiers.entries()) {
          if (!inRing(x, y, r, previousHeight)) break;
          previousHeight = h;
          const next = tiers[k + 1];
          if (!inRing(x, y, r, h)) set(x, y, k > 2 ? "earth-shade" : "sand-base");
          else set(x, y, next && inRing(x, y, next[0] + 1.6, h) ? "cream-light" : seat);
        }
      }
    for (const r of [24, 16])
      for (let a = 0; a < 360; a += 1)
        if (hash(Math.floor(a / 24), r) < 0.75) {
          const [x, y] = at(a, r, 0);
          if (cells[Math.floor(y) * OUTSIDE_SIZE + Math.floor(x)] === "sand-hi") set(x, y, "sand-base");
        }
    for (const [k, list] of [
      [0, [196, 206, 216, 226]],
      [1, [190, 201, 212, 223]],
      [2, [186, 199, 212]],
    ] as const)
      for (const a of list) {
        const [x, y] = at(a, tiers[k + 1]![0] + 2.8, tiers[k][1]),
          c = (
            [
              ["roof-base", "roof-shade"],
              ["water-base", "slate-base"],
              ["grass-shade", "foliage-deep"],
            ] as const
          )[Math.floor(hash(a, k, 8) * 3)]!;
        block(Math.round(x) - 2, Math.round(y) - 1, 4, 2, c[0]);
        block(Math.round(x) - 2, Math.round(y) + 1, 4, 1, c[1]);
      }
  }

  function roof() {
    // 赤い瓦屋根。左は広く、奥から右へ細くなる
    for (let a = 172; a <= 333; a += 0.25) {
      const wide = a < 236 ? 13 : a < 252 ? 10 : 6,
        from = 61,
        n = wide * 2;
      for (let i = 0; i <= n; i++) {
        const t = i / n,
          [x, y] = at(a, from - wide * t, 32 - t * wide * 0.45),
          deep = t * wide,
          row = Math.floor(deep / 4.3),
          calm = a > 246 && a < 294,
          joint = (((a / 6 + row * 0.5) % 1) + 1) % 1 < 0.16;
        set(
          x,
          y,
          i === 0
            ? "coral-soft"
            : i >= n - 1
              ? "roof-shade"
              : !calm && (joint || deep % 4.3 > 3.5)
                ? "roof-shade"
                : "roof-base",
        );
      }
    }
    for (let a = 170; a <= 318; a += 0.3)
      for (let r = 60.6; r < 64; r += 0.4) {
        const [x, y] = at(a, r, 33);
        set(x, y, r > 62.6 ? "cream-mid" : "cream-light");
      }
    for (const a of [184, 199, 214, 229, 311]) {
      const [x, y] = at(a, 62, 33);
      block(Math.round(x) - 2, Math.round(y) - 3, 4, 4, "cream-light");
      block(Math.round(x) - 2, Math.round(y) + 1, 4, 1, "sand-base");
    }
  }

  function outlineAndFlags() {
    for (let y = 1; y < OUTSIDE_SIZE - 1; y++)
      for (let x = 1; x < OUTSIDE_SIZE - 1; x++) {
        const i = y * OUTSIDE_SIZE + x;
        if (!wall[i] && (wall[i + 1] || wall[i - 1] || wall[i - OUTSIDE_SIZE] || wall[i + OUTSIDE_SIZE]))
          set(x, y, y > 40 && y < 141 ? "earth-shade" : "wood-deep");
      } // 建物の輪郭
    for (const a of [192, 221]) {
      const [x, y] = at(a, 62, 33),
        X = Math.round(x),
        Y = Math.round(y);
      block(X, Y - 12, 1, 13, "wood-base");
      block(X + 1, Y - 12, 1, 13, "wood-deep");
      block(X - 1, Y - 14, 4, 2, "accent-gold");
      for (const [j, width] of [3, 6, 7, 5, 2].entries())
        block(X + 2, Y - 11 + j, width, 1, a < 200 ? "water-base" : "roof-base");
    }
  }

  function rubble() {
    // 崩れた壁の草と、落ちた石
    for (const [a, w] of [
      [108, 5],
      [117, 7],
      [126, 6],
      [134, 4],
      [141, 5],
      [150, 4],
    ] as const) {
      const [x, y] = at(a, 59, height(a)),
        X = Math.round(x),
        Y = Math.round(y);
      block(X - 3, Y - 1, w, 2, "grass-shade");
      block(X - 2, Y - 2, w - 1, 2, "grass-base");
      block(X - 1, Y - 2, 2, 1, "grass-hi");
      if (a % 3 === 0) {
        block(X, Y + 2, 2, 4, "grass-shade");
        block(X, Y + 2, 1, 2, "grass-base");
      }
    }
    for (const [x, y, w] of [
      [18, 128, 7],
      [27, 133, 6],
      [12, 122, 4],
    ] as const) {
      block(x, y, w, 5, "earth-shade");
      block(x, y, w, 4, "sand-base");
      block(x, y, w, 2, "cream-light");
      block(x + 1, y + 5, 3, 1, "grass-shade");
    }
  }

  function crane() {
    // 踏み車の付いた起重機
    block(46, 101, 40, 2, "wood-base");
    block(46, 103, 40, 1, "wood-deep");
    for (let y = 78; y < 103; y++)
      for (let x = 44; x < 71; x++) {
        const dx = x + 0.5 - 57,
          dy = y + 0.5 - 90,
          r = Math.hypot(dx, dy),
          t = Math.atan2(dy, dx);
        if (r > 12) continue;
        const spoke = Math.abs(Math.sin(t * 4)) * r < 2.4;
        if (r > 11) set(x, y, "wood-deep");
        else if (r > 9) set(x, y, "wood-hi");
        else if (r > 8) set(x, y, "wood-deep");
        else if (r < 2 || spoke) set(x, y, r < 1.5 ? "wood-deep" : "wood-base");
      }
    line(56, 91, 49, 101, 2, "wood-base");
    line(57, 91, 64, 101, 2, "wood-base");
    line(62, 82, 98, 47, 1, "earth-shade"); // 綱
    line(75, 101, 97, 47, 3, "wood-base");
    line(74, 101, 96, 47, 1, "wood-hi");
    line(78, 101, 100, 47, 1, "wood-deep");
    for (const t of [0.25, 0.5, 0.75])
      block(Math.round(74 + 22 * t), Math.round(101 - 54 * t), 5, 1, "board-wood");
    block(96, 45, 5, 3, "wood-deep");
    block(99, 48, 1, 14, "wood-deep");
    block(94, 62, 11, 11, "wood-deep");
    block(95, 63, 9, 8, "sand-base");
    block(95, 63, 9, 3, "cream-light");
    block(99, 63, 1, 8, "earth-shade");
  }

  function scaffold() {
    // 右の足場（壁の手前）
    for (const [h, a0, a1] of [
      [32, 352, 408],
      [18, 356, 424],
      [6, 360, 424],
    ] as const)
      if (h > 6) {
        board(a0, a1, 65, h, 2);
        board(a0, a1, 66.4, h, 3);
      } else
        for (let a = a0; a < a1; a += 0.4) {
          const [x, y] = at(a, 66, h);
          set(x, y, "wood-base");
        }
    for (const [a, h] of [
      [353, 36],
      [6, 36],
      [20, 36],
      [34, 36],
      [48, 35],
      [64, 22],
    ] as const)
      pole(a, h);
    for (const [p, q] of [
      [6, 20],
      [34, 48],
    ] as const) {
      const s = at(p, 66, 18),
        t = at(q, 66, 31);
      line(s[0], s[1], t[0], t[1], 1, "wood-deep");
    }
    {
      const [x, y] = at(41, 67, 0),
        X = Math.round(x),
        Y = Math.round(y);
      block(X - 2, Y - 18, 1, 19, "wood-hi");
      block(X + 2, Y - 18, 1, 19, "wood-hi");
      for (let j = 0; j < 6; j++) block(X - 1, Y - 16 + j * 3, 3, 1, "wood-deep");
    }
  }

  function gate() {
    // 門。扉のマスは x=64〜79、y=128〜143
    shadow(90, 128, 5, 14);
    block(52, 141, 40, 3, "cream-mid");
    block(53, 110, 38, 32, "earth-shade");
    block(51, 107, 42, 6, "earth-shade");
    block(51, 102, 10, 6, "earth-shade");
    block(83, 102, 10, 6, "earth-shade");
    block(54, 110, 36, 32, "sand-base");
    for (let j = 0; j < 6; j++) {
      const y = 114 + j * 5;
      for (let i = -1; i < 4; i++) {
        const x = 54 + i * 10 + (j % 2) * 5,
          x0 = Math.max(54, x),
          x1 = Math.min(90, x + 9);
        if (x1 > x0 && hash(i, j, 12) < 0.6)
          block(x0, y, x1 - x0, 4, hash(i, j, 13) < 0.5 ? "cream-mid" : "sand-hi");
        if (x1 < 90 && x1 >= 54) block(x1, y, 1, 4, "earth-shade");
      }
      block(54, y + 4, 36, 1, "earth-shade");
    }
    block(52, 108, 40, 3, "cream-light");
    block(52, 111, 40, 1, "cream-mid");
    block(54, 112, 36, 1, "earth-shade");
    block(52, 103, 8, 5, "cream-light");
    block(84, 103, 8, 5, "cream-light");
    block(52, 107, 8, 1, "sand-base");
    block(84, 107, 8, 1, "sand-base");
    block(52, 140, 10, 4, "cream-light");
    block(82, 140, 10, 4, "cream-light");
    block(52, 143, 10, 1, "sand-base");
    block(82, 143, 10, 1, "sand-base");
    for (let j = 0; j < 27; j++) {
      const cut = [6, 4, 2, 1, 1][j] ?? 0;
      block(61 + cut, 117 + j, 22 - cut * 2, 1, "cream-light");
    }
    for (let j = 0; j < 25; j++) {
      const cut = [5, 3, 2, 1][j] ?? 0;
      block(63 + cut, 119 + j, 18 - cut * 2, 1, "wood-deep");
    }
    for (let j = 0; j < 24; j++) {
      const cut = [5, 3, 2, 1][j] ?? 0;
      block(64 + cut, 120 + j, 16 - cut * 2, 1, "ink-deep");
    }
    block(64, 138, 16, 6, "ink-dark");
    block(64, 141, 16, 3, "ink-mid");
    block(70, 114, 4, 5, "accent-gold");
    for (const x of [57, 84]) {
      block(x, 122, 3, 5, "slate-shade");
      block(x + 1, 123, 1, 3, "accent-gold");
    }
  }

  function garden() {
    // 敷石のすみの資材と、芝生の花・茂み
    block(114, 133, 14, 1, "wood-hi");
    block(114, 134, 14, 1, "wood-deep");
    block(112, 135, 14, 1, "wood-hi");
    block(112, 136, 14, 1, "wood-deep");
    block(116, 131, 11, 1, "wood-base");
    block(116, 132, 11, 1, "wood-deep");
    for (const [x, y] of [
      [4, 14],
      [15, 6],
      [134, 9],
      [123, 3],
    ] as const) {
      for (const [r, dx, dy, c] of [
        [6.5, 1, 2, "foliage-deep"],
        [6, 0, 0, "grass-shade"],
        [3.2, -1, -2, "grass-hi"],
        [2.6, 0, -1, "grass-shade"],
      ] as const)
        for (let j = -8; j < 9; j++)
          for (let i = -8; i < 9; i++)
            if (Math.hypot(i - dx + 0.5, (j - dy + 0.5) * 1.1) < r) set(x + i, y + j, c);
    }
    for (const [x, y, c] of [
      [8, 30, "cream-light"],
      [22, 22, "violet"],
      [30, 9, "blossom"],
      [112, 12, "cream-light"],
      [136, 28, "violet"],
      [141, 40, "accent-gold"],
      [40, 141, "violet"],
      [100, 142, "accent-gold"],
    ] as const) {
      block(x - 1, y, 3, 1, c);
      block(x, y - 1, 1, 3, c);
      set(x, y, "accent-gold");
    }
  }
  function paint() {
    // 横に続く同じ色と影をまとめて塗る。
    for (let y = 0; y < OUTSIDE_SIZE; y++) {
      for (let x = 0; x < OUTSIDE_SIZE; ) {
        const i = y * OUTSIDE_SIZE + x;
        let end = x + 1;
        while (
          end < OUTSIDE_SIZE &&
          cells[y * OUTSIDE_SIZE + end] === cells[i] &&
          shade[y * OUTSIDE_SIZE + end] === shade[i]
        )
          end++;
        rect(x, y, end - x, 1, cells[i]!);
        if (shade[i]) rect(x, y, end - x, 1, "wood-deep", 0.3);
        x = end;
      }
    }
  }
}
