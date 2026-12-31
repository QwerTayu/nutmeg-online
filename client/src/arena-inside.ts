// 見本（PR #11 の arena.js をもとにした案 1）を写したもの。
import type { PaletteName } from "@nutmeg/shared";
import { hash, type Rect } from "./arena-paint";

export const ARENA_SIZE = 336;
const CENTER = ARENA_SIZE / 2;
const FLOOR = 72,
  WALL = 138,
  TOP = 158; // 床・客席の外・外壁の上の外
const AISLES = [0, Math.PI, 0.72, Math.PI - 0.72] as const;
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function arenaInside(rect: Rect) {
  // 斜めの辺もドットの中心で判定し、横に続く部分をまとめて塗る。
  function shape(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    c: PaletteName,
    test: (x: number, y: number) => boolean,
    alpha = 1,
  ) {
    for (let y = Math.floor(y0); y <= y1; y++) {
      let start = -1;
      for (let x = Math.floor(x0); x <= Math.floor(x1) + 1; x++) {
        if (x <= x1 && test(x + 0.5, y + 0.5)) {
          if (start < 0) start = x;
        } else if (start >= 0) {
          rect(start, y, x - start, 1, c, alpha);
          start = -1;
        }
      }
    }
  }
  // 同じ幅の行をまとめ、中心を共有する長方形を重ねる。
  function disc(cx: number, cy: number, r: number, c: PaletteName) {
    let previous = 0;
    for (let d = Math.floor(r); d >= 0; d--) {
      const w = Math.floor(Math.sqrt(Math.max(0, r * r - (d + 0.5) ** 2)) + 0.5);
      if (w !== previous) rect(cx - w, cy - d - 1, w * 2, d * 2 + 2, c);
      previous = w;
    }
  }
  // 中心 (cx,cy)・向き a の、長さ hu*2・幅 hv*2 の四角
  const turned = (cx: number, cy: number, a: number, hu: number, hv: number, c: PaletteName, cut = 0) => {
    const R = Math.hypot(hu, hv) + 1,
      co = Math.cos(a),
      si = Math.sin(a);
    shape(cx - R, cy - R, cx + R, cy + R, c, (x, y) => {
      const u = Math.abs((x - cx) * co + (y - cy) * si),
        v = Math.abs((y - cy) * co - (x - cx) * si);
      return u <= hu && v <= hv && !(cut && u > hu - cut && v > hv - cut);
    });
  };
  const spot = (a: number, r: number): [number, number] => [
    CENTER + Math.cos(a) * r,
    CENTER + Math.sin(a) * r,
  ];
  const ray = (a: number, r0: number, r1: number, w: number, c: PaletteName) => {
    const [x, y] = spot(a, (r0 + r1) / 2);
    turned(x, y, a, (r1 - r0) / 2, w / 2, c);
  };
  const arcs = (r0: number, r1: number, a0: number, a1: number, c: PaletteName, alpha = 1) => {
    const p = [a0, (a0 + a1) / 2, a1].flatMap((a) => [spot(a, r0), spot(a, r1)]),
      xs = p.map((q) => q[0]),
      ys = p.map((q) => q[1]);
    shape(
      Math.min(...xs) - 2,
      Math.min(...ys) - 2,
      Math.max(...xs) + 2,
      Math.max(...ys) + 2,
      c,
      (x, y) => {
        const r = Math.hypot(x - CENTER, y - CENTER);
        return (
          r >= r0 && r < r1 && angleGap(Math.atan2(y - CENTER, x - CENTER), (a0 + a1) / 2) <= (a1 - a0) / 2
        );
      },
      alpha,
    );
  };
  const onAisle = (a: number, r: number, w: number) => AISLES.some((q) => angleGap(a, q) * r < w);
  const byGate = (x: number, y: number, w: number) => y > 234 && Math.abs(x - CENTER) < w;

  const pile = (x: number, y: number) => {
    rect(x + 1, y + 7, 13, 4, "slate-base");
    rect(x + 1, y + 7, 13, 2, "water-base");
    rect(x - 1, y + 4, 13, 4, "foliage-deep");
    rect(x - 1, y + 4, 13, 2, "grass-shade");
    rect(x, y, 13, 5, "roof-shade");
    rect(x, y, 13, 4, "roof-base");
    rect(x, y, 13, 1, "coral-soft");
    rect(x + 6, y + 2, 1, 1, "roof-shade");
    rect(x + 1, y + 11, 13, 1, "wood-deep", 0.4);
  };

  wallsAndSeats();
  floor();
  aislesAndCushions();
  gate();
  stageBuildings();
  stage();
  supplies();
  decorations();

  function wallsAndSeats() {
    rect(0, 0, ARENA_SIZE, ARENA_SIZE, "ink-deep");
    // 外壁: 南に見える正面、上の面、鋸壁
    for (const [d, c] of [
      [10, "earth-shade"],
      [9, "sand-base"],
      [5, "earth-shade"],
      [4, "sand-hi"],
    ] as const)
      disc(CENTER, CENTER + d, TOP, c);
    for (let i = 0; i < 26; i++)
      for (const row of [0, 1]) {
        const x = 18 + i * 12 + row * 6,
          y = Math.round(CENTER + Math.sqrt(Math.max(0, TOP * TOP - (x + 0.5 - CENTER) ** 2)));
        if (y > CENTER + 34) rect(x, y + row * 5, 1, 4, "earth-shade");
      }
    disc(CENTER, CENTER, TOP, "sand-base");
    const TEETH = 40;
    for (let i = 0; i < TEETH; i++) {
      const a = ((i + 0.5) / TEETH) * 2 * Math.PI,
        [x, y] = spot(a, TOP - 3);
      if (y < 60 && x > 106 && x < 230) continue;
      arcs(TOP - 7, TOP, a - 0.046, a + 0.046, "cream-light");
    }
    disc(CENTER, CENTER, TOP - 6, "earth-shade");
    disc(CENTER, CENTER, TOP - 7, "cream-mid");
    for (let i = 0; i < 30; i++) ray(((i + 0.5) / 30) * 2 * Math.PI, WALL + 3, TOP - 7, 1, "sand-base");
    disc(CENTER, CENTER, WALL + 2, "cream-light");
    disc(CENTER, CENTER, WALL - 1, "earth-shade");
    // 客席 4 段を、外から内へ重ねる
    const SEAT: PaletteName[] = ["board-wood", "sand-hi", "cream-mid", "cream-light"];
    for (let k = 3; k >= 0; k--) {
      const radius = FLOOR + k * 16;
      disc(CENTER, CENTER + (k < 3 ? 1 : 0), radius + (k < 3 ? 13.6 : 14.6), SEAT[k]!);
      if (k > 1) {
        disc(CENTER, CENTER, radius + 13, "sand-base");
        disc(CENTER, CENTER, radius + 12.2, "wood-base");
        disc(CENTER, CENTER, radius + 9, "wood-deep");
        disc(CENTER, CENTER, radius + 8, "wood-hi");
        disc(CENTER, CENTER, radius + 4.6, SEAT[k]!);
        const n = 26 + k * 5;
        for (let i = 0; i < n; i++)
          for (const back of [0, 1]) {
            // 色の違う板と、板の継ぎ目
            const a = ((i + back * 0.5) / n) * 2 * Math.PI,
              w = (2 * Math.PI) / n,
              h = hash(i, k, back),
              [x, y] = spot(a, radius + 9);
            if (y < 98 || byGate(x, y, 36) || onAisle(a, radius, 6)) continue;
            if (h < 0.18)
              arcs(
                radius + (back ? 9 : 4.6),
                radius + (back ? 12.2 : 8),
                a,
                a + w,
                back ? "wood-hi" : h < 0.09 ? "board-wood" : "wood-base",
              );
            ray(a, radius + (back ? 9 : 4.8), radius + (back ? 12 : 8), 1, "wood-deep");
          }
      } else {
        const n = 20 + k * 4;
        for (let i = 0; i < n; i++) {
          const a = ((i + 0.25) / n) * 2 * Math.PI,
            [x, y] = spot(a, radius + 8);
          if (y > 98 && !byGate(x, y, 30) && !onAisle(a, radius, 9))
            ray(a, radius + 1, radius + 13.6, 1, "sand-base");
        }
      }
      if (k < 3) disc(CENTER, CENTER, radius + 1.3, "cream-light");
      disc(CENTER, CENTER, radius, k ? "earth-shade" : "sand-base");
    }
  }

  function floor() {
    // 床: 縁石と、輪の目地
    disc(CENTER, CENTER, FLOOR - 1.4, "cream-light");
    disc(CENTER, CENTER, FLOOR - 3.4, "earth-shade");
    disc(CENTER, CENTER, FLOOR - 4.2, "sand-hi");
    for (let i = 0; i < 5; i++) {
      const r = 62 - i * 7.6,
        parts = 13 - i;
      disc(CENTER, CENTER, r, "sand-base");
      disc(CENTER, CENTER, r - 1, "sand-hi");
      for (let p = 0; p < parts; p++)
        if (hash(p, i, 7) < 0.34) {
          const a = ((p + hash(p, i, 8)) / parts) * 2 * Math.PI;
          arcs(r - 1.6, r + 0.6, a, a + 0.2, "sand-hi");
        }
    }
    for (let i = 0; i < 7; i++) {
      const q = Math.floor(hash(i, 2, 9) * 4),
        r = 62 - q * 7.6,
        a = (i / 7) * 2 * Math.PI + hash(i, 1, 9) * 0.4,
        w = 16 / r;
      arcs(r - 7.6, r - 1, a - w / 2, a + w / 2, i % 2 ? "cream-light" : "sand-base", i % 2 ? 0.5 : 0.35);
    } // 色の違う石
    for (let i = 0; i < 26; i++) {
      const [x, y] = spot(hash(i, 3, 9) * 6.28, 30 + hash(i, 4, 9) * 34);
      rect(Math.round(x), Math.round(y), 2, 1, "earth-shade");
    }
    // 真ん中の輪と 8 本の光
    disc(CENTER, CENTER, 26.5, "cream-light");
    disc(CENTER, CENTER, 25.5, "water-base");
    disc(CENTER, CENTER, 24.4, "azure");
    disc(CENTER, CENTER, 22, "cream-light");
    for (const d of [-14, -5, 4, 13]) {
      const h = Math.floor(Math.sqrt(21 * 21 - d * d));
      rect(CENTER + d, CENTER - h, 1, h * 2, "cream-mid");
      rect(CENTER - h, CENTER + d, h * 2, 1, "cream-mid");
    }
    for (const q of [0.25, 0.75]) {
      turned(CENTER + 1, CENTER + 1, q * Math.PI, 19, 1.1, "sand-base");
      turned(CENTER, CENTER, q * Math.PI, 19, 1.3, "accent-gold");
    }
    rect(CENTER - 20, CENTER + 1, 40, 2, "sand-base");
    rect(CENTER + 1, CENTER - 20, 2, 40, "sand-base");
    rect(CENTER - 20, CENTER - 2, 40, 3, "accent-gold");
    rect(CENTER - 2, CENTER - 20, 3, 40, "accent-gold");
    disc(CENTER, CENTER, 4.5, "roof-shade");
    disc(CENTER, CENTER, 3.4, "roof-base");
    rect(CENTER - 1, CENTER - 1, 2, 2, "coral-soft");
  }

  function aislesAndCushions() {
    // 段を上がる通路
    for (const a of AISLES) {
      const flat = Math.abs(Math.sin(a)) < 0.01;
      ray(a, FLOOR, WALL - 1, 14, "sand-base");
      ray(a, FLOOR, WALL - 1, 12, "cream-mid");
      for (let i = 0; i < 9; i++) {
        const r = FLOOR + 3 + i * 7.11;
        ray(a, r, r + 1.2, 12, "sand-base");
        if (flat) ray(a, r + 1.2, r + 3.4, 12, "cream-light");
      }
    }
    // 下 2 段の座布団
    const COLORS = {
      red: ["roof-base", "coral-soft", "roof-shade"],
      blue: ["water-base", "sky-hi", "slate-base"],
      green: ["grass-shade", "grass-base", "foliage-deep"],
    } as const;
    for (const k of [0, 1]) {
      const rc = FLOOR + k * 16 + 7.4,
        edge = 14.2 / rc,
        spots = []; // 通路と通路の間に、同じ間隔で並べる
      const north = [0.93, 0.72][k]!,
        gate = Math.PI / 2 - Math.asin([33, 39][k]! / rc);
      for (const [from, to] of [
        [-north, -edge],
        [edge, AISLES[2] - edge],
        [AISLES[2] + edge, gate],
      ] as const) {
        const n = Math.max(1, Math.round(((to - from) * rc) / 14.6));
        for (let i = 0; i <= n; i++) spots.push(from + ((to - from) * i) / n);
      }
      const all = [...spots, ...spots.map((a) => Math.PI - a)];
      for (let i = 0; i < all.length; i++) {
        const a = all[i]!,
          [x, y] = spot(a, rc),
          sy = Math.sin(a),
          h = hash(i, k, 1);
        if (hash(i, k, 5) < 0.05) continue;
        const kind =
            sy > 0.62
              ? h < 0.7
                ? "red"
                : "green"
              : sy > -0.1
                ? h < 0.88
                  ? "blue"
                  : "red"
                : h < 0.6
                  ? "green"
                  : "red",
          [mid, hi, lo] = COLORS[kind],
          turn = a + Math.PI / 2 + (hash(i, k, 2) - 0.5) * 0.16;
        turned(x, y + 0.8, turn, 6.2, 4, lo, 1);
        turned(x, y - 0.4, turn, 5.6, 3.3, mid, 1);
        const [hx, hy] = spot(a, rc + (sy < 0 ? 2.6 : -2.6));
        turned(hx, hy - 0.4, turn, 4.2, 0.5, hi);
        rect(Math.round(x), Math.round(y) - 1, 1, 1, lo);
      }
    }
  }

  function gate() {
    // 門からの道
    shape(144, 236, 191, 319, "cream-mid", (x, y) => Math.hypot(x - CENTER, y - CENTER) >= FLOOR);
    for (let j = 0; j < 7; j++)
      for (let i = 0; i < 4; i++) {
        const h = hash(i, j, 21);
        if (h < 0.6)
          rect(
            144 + i * 12,
            240 + j * 12 - (j ? 0 : 1),
            12,
            j === 6 ? 8 : 12,
            h < 0.2 ? "sand-hi" : "cream-light",
          );
      }
    for (let j = 0; j < 7; j++) rect(144, 240 + j * 12, 48, 1, "sand-base");
    for (let i = 1; i < 4; i++) rect(144 + i * 12, 240, 1, 80, "sand-base");
    for (const m of [0, 1]) {
      // 道の両わきの壁
      const x0 = m ? 192 : 130;
      // y=14・15は横切れるので、壁の手前は平らな石の帯にする。
      const strip = m ? 192 : 140;
      rect(strip, 237, 4, 18, "cream-mid");
      for (const y of [240, 252]) rect(strip, y, 4, 1, "sand-base");
      rect(x0, 255, 14, 67, "cream-light");
      rect(x0 + 1, 256, 12, 64, "cream-mid");
      for (let y = 266; y < 318; y += 11) rect(x0 + 1, y, 12, 1, "sand-base");
      rect(m ? 206 : 129, 256, 1, 62, "earth-shade");
      rect(x0, 320, 14, 2, "sand-base");
      rect(m ? 189 : 144, 246, 3, 74, "earth-shade", 0.45);
    }
    rect(144, 320, 48, 16, "cream-mid");
    rect(144, 334, 48, 2, "sand-base"); // 門の柱と敷物
    for (const x of [145, 178]) {
      rect(x, 319, 13, 13, "cream-light");
      rect(x + 2, 321, 9, 9, "cream-mid");
      rect(x, 332, 13, 4, "sand-base");
      rect(x + 4, 323, 5, 5, "slate-shade");
      rect(x + 5, 324, 3, 3, "accent-gold");
    }
    rect(160, 319, 16, 17, "roof-shade");
    rect(161, 320, 14, 15, "accent-gold");
    rect(162, 322, 12, 11, "roof-base");
    rect(166, 325, 4, 5, "accent-gold");
    rect(167, 326, 2, 3, "roof-base");
  }

  function stageBuildings() {
    // れんがの正面
    const bricks = (x: number, y: number, w: number, h: number, seed: number) => {
      rect(x, y, w, h, "sand-base");
      for (let row = 0; row * 6 < h; row++) {
        const y0 = y + row * 6,
          hh = Math.min(5, h - row * 6),
          off = (row % 2) * 6;
        for (let q = 0; q * 12 - off < w; q++) {
          const x0 = Math.max(x, x + q * 12 - off),
            x1 = Math.min(x + w, x + q * 12 - off + 11),
            c = hash(q, row, seed);
          if (c < 0.5) rect(x0, y0, x1 - x0, hh, c < 0.18 ? "cream-mid" : "sand-hi");
          if (x1 < x + w) rect(x1, y0, 1, hh, "earth-shade");
        }
        if (row * 6 + 5 < h) rect(x, y0 + 5, w, 1, "earth-shade");
      }
    };
    const arch = (x: number, y: number, w: number, h: number, c: PaletteName) => {
      for (let j = 0; j < h; j++) {
        const cut = Math.max(
          0,
          Math.round(w / 2 - Math.sqrt(Math.max(0, (w / 2) ** 2 - Math.max(0, w / 2 - j - 0.5) ** 2))),
        );
        rect(x + cut, y + j, w - cut * 2, 1, c);
      }
    };

    // 舞台の両わきの棟
    for (const m of [0, 1]) {
      const X = (x: number, w: number) => (m ? ARENA_SIZE - x - w : x),
        mirrorRect: Rect = (x, y, w, h, c) => rect(X(x, w), y, w, h, c);
      shape(
        X(56, 56),
        47,
        X(56, 56) + 55,
        71,
        "cream-light",
        (x, y) => Math.hypot(x - CENTER, y - CENTER) < 148,
      );
      for (let j = 0; j < 15; j++) {
        const cut = Math.max(0, 7 - j);
        mirrorRect(
          76 + cut,
          38 + j,
          32 - cut * 2,
          1,
          j % 4 === 3 ? "roof-shade" : j < 1 ? "coral-soft" : "roof-base",
        );
        if (j % 4 !== 3)
          for (let i = 78 + ((j >> 2) % 2) * 2; i < 107 - cut; i += 4)
            if (i > 77 + cut) mirrorRect(i, 38 + j, 1, 1, "roof-shade");
      }
      mirrorRect(78, 53, 28, 11, "sand-hi");
      mirrorRect(78, 53, 28, 1, "earth-shade");
      for (const x of [82, 96]) {
        mirrorRect(x, 55, 6, 7, "wood-deep");
        mirrorRect(x + 1, 56, 4, 5, "water-base");
        mirrorRect(x + 1, 56, 2, 2, "sky-hi");
      }
      bricks(X(52, 60), 72, 60, 24, 31 + m);
      mirrorRect(50, 66, 62, 2, "cream-light");
      mirrorRect(50, 68, 62, 3, "sand-base");
      for (let x = 51; x < 111; x += 4) mirrorRect(x, 68, 2, 3, "cream-light");
      mirrorRect(50, 71, 62, 2, "cream-light");
      mirrorRect(52, 73, 60, 1, "earth-shade");
      mirrorRect(52, 93, 60, 2, "cream-mid");
      mirrorRect(52, 95, 60, 1, "earth-shade");
      arch(X(57, 16), 79, 16, 16, "cream-light");
      arch(X(60, 10), 82, 10, 13, "ink-mid");
      arch(X(61, 8), 84, 8, 11, "slate-shade"); // 出入り口
      const [c, lo] = m ? (["water-base", "slate-base"] as const) : (["roof-base", "roof-shade"] as const); // 旗
      mirrorRect(81, 70, 18, 2, "accent-gold");
      mirrorRect(83, 72, 14, 17, c);
      mirrorRect(83, 72, 1, 17, "accent-gold");
      mirrorRect(96, 72, 1, 17, "accent-gold");
      mirrorRect(86, 72, 1, 17, lo);
      mirrorRect(93, 72, 1, 17, lo);
      for (const x of [83, 88, 93]) mirrorRect(x, 89, 4, 2, c);
      for (let j = -4; j <= 4; j++)
        mirrorRect(90 - (4 - Math.abs(j)), 79 + j, 2 * (4 - Math.abs(j)) || 1, 1, "accent-gold");
      mirrorRect(103, 62, 7, 3, "jade");
      mirrorRect(104, 65, 5, 2, "grass-shade");
      mirrorRect(104, 59, 5, 3, "accent-gold");
      mirrorRect(105, 58, 3, 2, "cream-light"); // かがり火
      for (const [x, y] of [
        [74, 74],
        [75, 77],
        [76, 75],
        [54, 88],
        [53, 85],
        [55, 91],
        [106, 88],
        [108, 91],
        [107, 84],
      ] as const)
        mirrorRect(x, y, 3, 2, y % 2 ? "grass-shade" : "grass-base");
      rect(X(52, 60), 96, 60, 4, "wood-deep", 0.4);
    }

    // 舞台の後ろの正面
    bricks(106, 13, 124, 35, 41);
    for (let j = 0; j < 12; j++) {
      const w = 20 + j * 10;
      rect(CENTER - w / 2, j + 1, w, 1, "cream-light");
      if (j > 2) {
        const q = w - 34;
        if (q > 0) rect(CENTER - q / 2, j + 1, q, 1, j === 11 ? "sand-base" : "roof-base");
      }
    }
    rect(164, 5, 8, 6, "accent-gold");
    rect(166, 4, 4, 8, "accent-gold");
    rect(166, 0, 4, 3, "accent-gold");
    rect(110, 8, 4, 4, "accent-gold");
    rect(222, 8, 4, 4, "accent-gold");
    rect(104, 12, 128, 2, "cream-light");
    rect(104, 14, 128, 1, "sand-base");
    rect(104, 25, 128, 2, "cream-light");
    rect(106, 27, 124, 1, "roof-base");
    rect(106, 28, 124, 1, "earth-shade");
    const cols = [109, 128, 147, 181, 200, 219];
    for (const x of [118, 137, 191, 210]) {
      arch(x, 15, 9, 10, "roof-base");
      for (const i of [2, 6]) rect(x + i, 16, 1, 9, "roof-shade");
      rect(x, 23, 9, 1, "accent-gold");
    }
    for (const x of cols) {
      rect(x, 15, 8, 1, "cream-light");
      rect(x + 1, 16, 6, 9, "cream-mid");
      rect(x + 1, 16, 2, 9, "cream-light");
      rect(x + 6, 16, 1, 9, "sand-base");
      rect(x - 1, 29, 10, 3, "cream-light");
      rect(x, 32, 8, 1, "accent-gold");
      rect(x, 33, 8, 12, "cream-mid");
      rect(x, 33, 2, 12, "cream-light");
      rect(x + 3, 33, 1, 12, "cream-light");
      rect(x + 5, 33, 1, 12, "sand-base");
      rect(x + 7, 33, 1, 12, "earth-shade");
      rect(x - 1, 45, 10, 3, "cream-light");
      rect(x - 1, 47, 10, 1, "sand-base");
    }
    for (const [x, y, w] of [
      [138, 34, 8],
      [159, 30, 18],
      [190, 34, 8],
    ] as const) {
      arch(x - 1, y - 1, w + 2, 49 - y, "wood-deep");
      arch(x, y, w, 48 - y, "wood-base");
      for (let i = 3; i < w; i += 4) rect(x + i, y + 2, 1, 46 - y, "wood-deep");
      rect(x, y + 5, w, 1, "ink-dark");
      rect(x, 44, w, 1, "ink-dark");
    }
    rect(167, 32, 1, 16, "wood-deep");
    rect(165, 39, 1, 2, "accent-gold");
    rect(169, 39, 1, 2, "accent-gold");
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 2 * Math.PI;
      rect(
        Math.round(CENTER + Math.cos(a) * 6 - 1),
        Math.round(20 + Math.sin(a) * 6 - 1),
        2,
        2,
        "accent-gold",
      );
    }
    disc(CENTER, 20, 5.2, "roof-shade");
    disc(CENTER, 20, 2.6, "coral");
  }

  function stage() {
    // 舞台
    rect(112, 48, 112, 44, "wood-hi");
    for (let row = 0; row < 9; row++) {
      const y = 48 + row * 5,
        off = (row * 37) % 50;
      for (let x = 112 - off; x < 224; x += 50) {
        const x0 = Math.max(112, x);
        if (hash(x, row, 51) < 0.35) rect(x0, y, Math.min(224, x + 50) - x0, 4, "board-wood");
        if (x > 112) rect(x, y, 1, 4, "wood-deep");
      }
      rect(112, y + 4, 112, 1, "earth-shade");
    }
    rect(112, 91, 112, 1, "sand-hi");
    rect(112, 92, 112, 3, "wood-base");
    rect(112, 95, 112, 1, "wood-deep");
    rect(112, 48, 112, 3, "wood-deep", 0.4);
    rect(112, 51, 3, 40, "wood-deep", 0.25);
    rect(221, 51, 3, 40, "wood-deep", 0.25);
    for (const x of [117, 136, 197, 216]) {
      rect(x, 88, 4, 4, "slate-shade");
      rect(x + 1, 87, 2, 3, "accent-gold");
    }
    for (const [x, y, c] of [
      [134, 78, "grass-shade"],
      [156, 70, "cream-light"],
      [185, 78, "cream-light"],
      [203, 65, "water-base"],
      [140, 62, "roof-base"],
    ] as const) {
      rect(x - 2, y, 5, 1, c);
      rect(x, y - 2, 1, 5, c);
    }
    const roll = (x: number, y: number, w: number, c: PaletteName, hi: PaletteName, lo: PaletteName) => {
      rect(x, y, w, 6, c);
      rect(x, y, w, 1, hi);
      rect(x, y + 5, w, 1, lo);
      for (let i = 0; i <= w; i += 9) rect(Math.min(x + i, x + w - 2), y, 2, 6, "accent-gold");
      rect(x, y + 6, w, 1, "wood-deep", 0.5);
    };
    roll(176, 51, 29, "water-base", "sky-hi", "slate-base");
    pile(115, 53);
    disc(214, 68, 4, "sand-hi");
    disc(214, 68, 2.8, "sand-base");
    disc(214, 68, 1.6, "wood-base");
    // 舞台に上がる石の段
    for (let i = 0; i < 3; i++) {
      rect(146 - i * 2, 96 + i * 3, 44 + i * 4, 2, "cream-light");
      rect(146 - i * 2, 98 + i * 3, 44 + i * 4, 1, "sand-base");
    }
    rect(112, 96, 30, 3, "wood-deep", 0.4);
    rect(194, 96, 30, 3, "wood-deep", 0.4);
    rect(142, 105, 52, 1, "earth-shade", 0.5);
  }

  function supplies() {
    // 床の端の資材
    for (const q of [-1, 1])
      turned(117 + q * 4 * Math.sin(1.15), 151 + q * 4 * Math.cos(1.15), -1.15, 13, 1.1, "wood-base"); // はしご
    for (let q = -2; q <= 2; q++)
      turned(117 + q * 4.6 * Math.cos(1.15), 151 - q * 4.6 * Math.sin(1.15), -1.15, 0.9, 3, "wood-hi");
    turned(222, 181, -1.05, 11, 4.6, "wood-deep");
    for (const [q, c] of [
      [-3, "wood-hi"],
      [0, "wood-base"],
      [3, "wood-hi"],
    ] as const)
      turned(222 + q * Math.sin(1.05), 180 + q * Math.cos(1.05), -1.05, 11, 1.1, c); // 角材
    for (const [x, y] of [
      [214, 150],
      [225, 152],
      [219, 145],
    ] as const) {
      rect(x, y, 10, 7, "earth-shade");
      rect(x, y, 10, 6, "sand-base");
      rect(x, y, 10, 4, "cream-light");
      rect(x, y + 3, 10, 1, "cream-mid");
    } // 石
    turned(131, 125, -0.35, 12, 3.2, "roof-shade");
    turned(131, 124, -0.35, 12, 2.6, "roof-base");
    turned(130.4, 122.4, -0.35, 12, 0.6, "coral-soft");
    for (const q of [-11, -3.5, 4, 11])
      turned(131 + q * Math.cos(0.35), 124.3 - q * Math.sin(0.35), -0.35, 0.9, 3.2, "accent-gold"); // 巻いた敷物
    pile(200, 119);
    turned(145, 212, 0.5, 9, 0.8, "wood-base");
    turned(153, 216.6, 0.5 + Math.PI / 2, 5, 1.3, "wood-deep"); // とんぼ
    for (const [x, y] of [
      [123, 205],
      [132, 211],
    ] as const) {
      disc(x, y + 1, 5, "wood-deep");
      disc(x, y, 5, "wood-base");
      disc(x, y, 3.7, "ink-dark");
      disc(x, y, 3.2, "water-base");
      rect(x - 2, y - 2, 2, 1, "sky-hi");
    } // 手おけ
    disc(208, 206, 4, "sand-base");
    disc(208, 206, 2.6, "earth-shade");
    disc(208, 206, 1.5, "sand-hi"); // 縄
  }

  function decorations() {
    // 客席の小物
    const at = (deg: number, r: number): [number, number] => [
      Math.round(CENTER + Math.cos((deg * Math.PI) / 180) * r),
      Math.round(CENTER + Math.sin((deg * Math.PI) / 180) * r),
    ];
    for (const deg of [-32, -14, 14, 28, 56, 124, 152, 166, 194, 212]) {
      const [x, y] = at(deg, 74);
      rect(x - 1, y - 1, 3, 3, "wood-base");
      rect(x, y - 2, 1, 2, "accent-gold");
    } // ろうそく
    for (const deg of [9, 33, 52, 128, 147, 171, 193, -13]) {
      const [x, y] = at(deg, 140);
      rect(x - 2, y - 3, 5, 6, "slate-shade");
      rect(x - 1, y - 2, 3, 4, "accent-gold");
      rect(x, y - 1, 1, 2, "cream-light");
    } // 壁のあかり
    for (const [deg, r] of [
      [158, 111],
      [198, 95],
      [25, 95],
    ] as const) {
      const [x, y] = at(deg, r);
      disc(x, y + 1, 5, "wood-deep");
      disc(x, y, 5, "accent-gold");
      disc(x, y, 3, "roof-base");
      disc(x, y - 1, 2.4, "sand-hi");
    } // 麦わら帽子

    // 外壁の蔦と旗
    for (let i = 0; i < 120; i++) {
      const c = Math.floor(hash(i, 0, 61) * 15),
        a = (c / 15) * 2 * Math.PI + (hash(i, 1, 61) - 0.5) * 0.24,
        r = WALL + 4 + hash(i, 2, 61) * 12,
        x = Math.floor(CENTER + Math.cos(a) * r),
        y = Math.floor(CENTER + Math.sin(a) * r);
      if ((y < 98 && x > 48 && x < 288) || (y > 250 && Math.abs(x - CENTER) < 42)) continue;
      rect(
        x,
        y,
        2 + Math.floor(hash(i, 3) * 2),
        2,
        (["grass-base", "grass-shade", "grass-hi"] as const)[Math.floor(hash(i, 4) * 3)]!,
      );
    }
    for (let i = 0; i < 34; i++) {
      const x = Math.floor(50 + hash(i, 0, 71) * 236);
      if (x > 124 && x < 210) continue;
      const e = CENTER + Math.sqrt(TOP * TOP - (x - CENTER) ** 2),
        y = Math.floor(e + hash(i, 1, 71) * 6);
      if (y < 332) rect(x, y, 3, 2, i % 3 ? "grass-shade" : "grass-base");
    }
    for (const [deg, c, hi] of [
      [183, "water-base", "sky-hi"],
      [-12, "roof-base", "coral-soft"],
      [217, "roof-base", "coral-soft"],
      [-37, "water-base", "sky-hi"],
      [140, "roof-base", "coral-soft"],
      [40, "water-base", "sky-hi"],
    ] as const) {
      const [x, y] = at(deg, 148);
      rect(x + 2, y, 5, 2, "wood-deep", 0.35);
      rect(x, y - 15, 2, 17, "wood-base");
      rect(x, y - 9, 2, 2, "cream-mid");
      rect(x - 1, y - 17, 4, 3, "accent-gold");
      for (let j = 0; j < 8; j++) {
        const w = (11 - Math.abs(j - 3.5) * 2.6) | 0;
        rect(x + 2, y - 14 + j, Math.max(2, w), 1, j < 2 ? hi : c);
      }
    }
  }
}
