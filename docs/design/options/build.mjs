#!/usr/bin/env node
/**
 * nutmeg-online デザインシステム: 案 A（a-16-db32）ドット絵アセット生成スクリプト
 *
 * 使い方:
 *   node docs/design/options/build.mjs
 *
 * - Node.js 標準モジュール（node:fs / node:path / node:zlib / node:url）のみ使用。
 * - すべてのアセットは文字列グリッド（1 文字 = 1 ピクセル）とパレット定義から生成する。
 * - 文字列グリッドを直接書き換えて再実行すれば、手でドットを修正できる。
 *
 * 共通文字記号（32 色マスターパレットへ対応付け）:
 *   '.' 透明 / ':' 接地影（最暗インク色 α=90）
 *   ニュートラル: k(最暗インク) d(暗UI) m(中UI) l(明UI) c(クリーム影) w(クリーム明)
 *   自然:         G(草ハイライト) g(草ベース) e(草影) f(深緑影)
 *   土・石:       S(明石) s(石/道ベース) t(土影/目地) b(こげ茶/樹皮)
 *   木・屋根:     O(明木目) o(木ベース) R(屋根/赤) r(屋根影/暗赤)
 *   水・スレート: B(水ハイライト) u(水ベース) q(壁スレート) p(壁影)
 *   モニター・状態: n(CRT地) v(CRT明緑) Y(金/灯り) X(赤アクセント)
 *   予約枠（プレイヤー担当用・小物アクセント共用）: 1〜6
 *
 * ※ プレイヤーのドット絵は別途担当のため本スクリプトの対象外（player.png は生成しない）。
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const ROOT = dirname(fileURLToPath(import.meta.url));

// ============================================================================
// 1. パレット定義（すべて自作・純黒 #000000 / 純白 #ffffff 不使用・色相シフト）
// ============================================================================

const PALETTE_32_DB32 = [
  { char: "k", name: "ink-deep", hex: "#1e1c2a" },
  { char: "d", name: "ink-dark", hex: "#2e2c3f" },
  { char: "m", name: "ink-mid", hex: "#4a4861" },
  { char: "l", name: "ink-light", hex: "#7c7b94" },
  { char: "c", name: "cream-mid", hex: "#dfd6c3" },
  { char: "w", name: "cream-light", hex: "#f6f0e2" },
  { char: "G", name: "grass-hi", hex: "#a8c95e" },
  { char: "g", name: "grass-base", hex: "#6fa34e" },
  { char: "e", name: "grass-shade", hex: "#427545" },
  { char: "f", name: "foliage-deep", hex: "#284d3a" },
  { char: "S", name: "sand-hi", hex: "#ead6ad" },
  { char: "s", name: "sand-base", hex: "#cca978" },
  { char: "t", name: "earth-shade", hex: "#946b48" },
  { char: "b", name: "wood-deep", hex: "#5c3e31" },
  { char: "O", name: "wood-hi", hex: "#d9965b" },
  { char: "o", name: "wood-base", hex: "#ad673e" },
  { char: "R", name: "roof-base", hex: "#c25547" },
  { char: "r", name: "roof-shade", hex: "#7d3038" },
  { char: "B", name: "sky-hi", hex: "#8fd3e8" },
  { char: "u", name: "water-base", hex: "#4d94b8" },
  { char: "q", name: "slate-base", hex: "#52607d" },
  { char: "p", name: "slate-shade", hex: "#353d54" },
  { char: "n", name: "crt-bg", hex: "#152922" },
  { char: "v", name: "crt-text", hex: "#a6edb4" },
  { char: "Y", name: "accent-gold", hex: "#f2c14e" },
  { char: "X", name: "alert-red", hex: "#e05a5a" },
  { char: "1", name: "reserved-1", hex: "#e06666" },
  { char: "2", name: "reserved-2", hex: "#e89c4a" },
  { char: "3", name: "reserved-3", hex: "#5cb88a" },
  { char: "4", name: "reserved-4", hex: "#56a3d1" },
  { char: "5", name: "reserved-5", hex: "#8d7bd4" },
  { char: "6", name: "reserved-6", hex: "#d972a6" },
];

const OPTIONS = [
  {
    id: "a-16-db32",
    label: "案 A: 16px / 32 色マスター（採用）",
    tileSize: 16,
    palette: PALETTE_32_DB32,
  },
];

// ============================================================================
// 2. PNG RGBA エンコーダ＆キャンバス描画ヘルパ（外部依存なし）
// ============================================================================

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function encodePngRgba(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: None
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function makeCanvas(width, height) {
  return { width, height, data: Buffer.alloc(width * height * 4) };
}

function setPx(canvas, x, y, rgba) {
  if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
  const i = (y * canvas.width + x) * 4;
  if (rgba[3] === 0) return;
  if (rgba[3] === 255 || canvas.data[i + 3] === 0) {
    canvas.data[i] = rgba[0];
    canvas.data[i + 1] = rgba[1];
    canvas.data[i + 2] = rgba[2];
    canvas.data[i + 3] = rgba[3];
    return;
  }
  // アルファ合成（重ね描き時）
  const sa = rgba[3] / 255;
  const da = canvas.data[i + 3] / 255;
  const outA = sa + da * (1 - sa);
  for (let c = 0; c < 3; c++) {
    canvas.data[i + c] = Math.round((rgba[c] * sa + canvas.data[i + c] * da * (1 - sa)) / outA);
  }
  canvas.data[i + 3] = Math.round(outA * 255);
}

function buildCharMap(option) {
  const map = {};
  for (const entry of option.palette) {
    const [r, g, b] = hexToRgb(entry.hex);
    map[entry.char] = [r, g, b, 255];
  }
  const [kr, kg, kb] = hexToRgb(option.palette[0].hex);
  map[":"] = [kr, kg, kb, 92];
  map["."] = [0, 0, 0, 0];
  return map;
}

/** 文字列配列のピクセルグリッドをキャンバスへ描画（サイズ検証付き） */
function drawGrid(canvas, ox, oy, rows, colorMap, label = "grid", forbidChars = null) {
  const h = rows.length;
  const w = rows[0].length;
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    if (row.length !== w) {
      throw new Error(`[${label}] row ${y} length ${row.length} !== expected ${w}`);
    }
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (forbidChars && forbidChars.has(ch)) {
        throw new Error(`[${label}] forbidden char '${ch}' at (${x},${y})`);
      }
      const rgba = colorMap[ch];
      if (!rgba) throw new Error(`[${label}] unknown char '${ch}' at (${x},${y})`);
      if (rgba[3] > 0) setPx(canvas, ox + x, oy + y, rgba);
    }
  }
}

const RESERVED_CHARS = new Set(["1", "2", "3", "4", "5", "6"]);

/** 可変文字グリッド（文字列配列の編集・合成用） */
function blankGrid(w, h, fill = ".") {
  return Array.from({ length: h }, () => Array(w).fill(fill));
}
function stampRect(g, x, y, w, h, ch) {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const py = y + dy;
      const px = x + dx;
      if (py >= 0 && py < g.length && px >= 0 && px < g[0].length) g[py][px] = ch;
    }
  }
}
function stampGrid(g, ox, oy, rows) {
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x];
      if (ch !== "." && oy + y >= 0 && oy + y < g.length && ox + x >= 0 && ox + x < g[0].length) {
        g[oy + y][ox + x] = ch;
      }
    }
  }
}
function finalizeGrid(g) {
  return g.map((row) => row.join(""));
}

// ============================================================================
// 3. 16px アセット定義（案 A: a-16-db32 の文字列グリッド）
// ============================================================================

// --- 3.1 タイル 16×16（6 種 × 2 バリエーション）---
const TILES_16 = {
  // 草: 低コントラストな葉束クラスター（シームレス）
  grass: [
    [
      "gggggggggggggggg",
      "ggGggggggggggGgg",
      "gGgggeggggggGggg",
      "gggggegggggggggg",
      "gggggggggGgggggg",
      "gggggggggGgggggg",
      "ggggeggggggggggg",
      "gggggggggggggegg",
      "gggggggggggggggg",
      "gGgggggggggggggg",
      "gGggggggggGggggg",
      "gggggeggggGgggge",
      "gggggggggggggggg",
      "gggggggggegggggg",
      "gggGgggggggggggg",
      "gggggggggggggggg",
    ],
    [
      "gggggggggggggggg",
      "gggGgggggggggggg",
      "ggGgggegggggGggg",
      "gggggggggggGgegg",
      "ggggggGggggggggg",
      "gggggGgGgggggggg",
      "ggggggeggggggggg",
      "gggegggggggggggg",
      "ggggggggggggGggg",
      "gggggggggggGgggg",
      "ggGggggggggggegg",
      "gGgggegggggggggg",
      "ggggggggggGggggg",
      "gggggggggGgggegg",
      "gggggegggggggggg",
      "gggggggggggggggg",
    ],
  ],
  // 道: 踏み固めた土と小石
  street: [
    [
      "ssssssssssssssss",
      "ssSsssssssssssss",
      "sSstssssssssssss",
      "sssssssssssSssss",
      "sssssssssssstsss",
      "ssssstssssssssss",
      "ssssssssssssssss",
      "ssSssssssssssSss",
      "ssssssssssssstss",
      "sssssssSssssssss",
      "ssssssstssssssss",
      "ssssssssssssssss",
      "sstsssssssssssss",
      "ssssssssssSsssss",
      "ssssssssssstssss",
      "ssssssssssssssss",
    ],
    [
      "ssssssssssssssss",
      "sssssSssssssssss",
      "ssssstssssssssss",
      "ssssssssssssSsss",
      "ssSssssssssstsss",
      "sstsssssssssssss",
      "ssssssssSsssssss",
      "sssssssSstssssss",
      "ssssssssssssssss",
      "sssSssssssssssss",
      "sssstssssssSssss",
      "ssssssssssstssss",
      "ssssssssssssssss",
      "sssssstssssssSss",
      "ssSsssssssssstss",
      "ssssssssssssssss",
    ],
  ],
  // 石畳（広場）: 互い違いの切石、低コントラストで前景が映える穏やかな目地
  plaza: [
    [
      "sSSSSSSSsSSSSSSS",
      "sSccccScsSccccSc",
      "sSccccScsSccccSc",
      "sSccccScsSccccSc",
      "sSccccScsSccccSc",
      "sSccccScsSccccSc",
      "sccccccssccccccs",
      "tssssssstsssssss",
      "SSSsSSSSSSSsSSSS",
      "cScsSccccScsSccc",
      "cScsSccccScsSccc",
      "cScsSccccScsSccc",
      "cScsSccccScsSccc",
      "cScsSccccScsSccc",
      "ccssccccccsscccc",
      "ssstssssssstssss",
    ],
    [
      "sSSSSSSSsSSSSSSS",
      "sSccccScsSccccSc",
      "sScccsScsSccccSc",
      "sSccccScsSccccSc",
      "sSccccScsSccsSSc",
      "sSccccScsSccccSc",
      "sccccccssccccccs",
      "tssssssstsssssss",
      "SSSsSSSSSSSsSSSS",
      "cScsSccccScsSccc",
      "cScsSccccScsSccc",
      "cScsSccssScsSccc",
      "cScsSccccScsSccc",
      "cScsSccccScsSccc",
      "ccssccccccsscccc",
      "ssstssssssstssss",
    ],
  ],
  // 床（部屋の木板）: 互い違いの板目と釘
  floor: [
    [
      "OOOOOOOOOOObOOOO",
      "oobooooooOOboboo",
      "oooooooooooboooo",
      "bbbbbbbbbbbbbbbb",
      "OOOOObOOOOOOOOOO",
      "ooOOObobooooooOo",
      "oooooboooooooooo",
      "bbbbbbbbbbbbbbbb",
      "OOOOOOOOOOOOObOO",
      "oobooooooooOObob",
      "oooooooooooooboo",
      "bbbbbbbbbbbbbbbb",
      "OOObOOOOOOOOOOOO",
      "oOOboboooooooOOo",
      "oooboooooooooooo",
      "bbbbbbbbbbbbbbbb",
    ],
    [
      "OOOOOOOOOOObOOOO",
      "oobooOoooOOboboo",
      "oooooOoooooboooo",
      "bbbbbbbbbbbbbbbb",
      "OOOOObOOOOOOOOOO",
      "ooOOOboboooOoooo",
      "ooooobooooOOoooo",
      "bbbbbbbbbbbbbbbb",
      "OOOOOOOOOOOOObOO",
      "ooboooOOoooOObob",
      "oooooooooooooboo",
      "bbbbbbbbbbbbbbbb",
      "OOObOOOOOOOOOOOO",
      "oOOboboooOoooOOo",
      "oooboooooooooooo",
      "bbbbbbbbbbbbbbbb",
    ],
  ],
  // 壁: 上端の明るい天面＋互い違いの石積み正面＋暗い接地縁
  wall: [
    [
      "llllllllllllllll",
      "lqqqqqqqqqqqqqql",
      "lqqqqqqqqqqqqqql",
      "pppppppppppppppp",
      "kqqqqqqkqqqqqqqk",
      "klqqqqqklqqqqqqk",
      "kqqqqqqkqqqqqqqk",
      "kqqqqppkqqqqqppk",
      "kppppppkpppppppk",
      "qqqkqqqqqqqkqqqq",
      "qqqklqqqqqqklqqq",
      "qqqkqqqqqqqkqqqq",
      "qppkqqqqqppkqqpp",
      "pppkpppppppkpppp",
      "pppppppppppppppp",
      "kkkkkkkkkkkkkkkk",
    ],
    [
      "llllllllllllllll",
      "lqqqqqqqqqqqqqql",
      "lqqqqqeeqqqqqqql",
      "ppppppeepppppppp",
      "kqqqqqqkqqqqqqqk",
      "klqqqqqklqqqqqqk",
      "kqqqqqqkqqqqqqqk",
      "kqqqqppkqqqqqppk",
      "kppppppkpppppppk",
      "qqqkqqqqqqqkqqqq",
      "qqqklqqeeqqklqqq",
      "qqqkqqqegqqkqqqq",
      "qppkqqqqqppkqqpp",
      "pppkpppppppkpppp",
      "pppppppppppppppp",
      "kkkkkkkkkkkkkkkk",
    ],
  ],
  // 水: 穏やかな水面と左上光のきらめき
  water: [
    [
      "uuuuuuuuuuuuuuuu",
      "uuBBuuuuuuuuuuuu",
      "uBwwBuuuuuuuuuuu",
      "uuuuuuuuuuuBBuuu",
      "uuuuuuuuuuBuuuuu",
      "uuuuqquuuuuuuuuu",
      "uuuuuuuuuuuuuuuu",
      "uuuuuuuuBBuuuuuu",
      "uuuuuuuBwwBuuuuu",
      "uuuuuuuuuuuuuuuu",
      "uBBuuuuuuuuuqquu",
      "uBuuuuuuuuuuuuuu",
      "uuuuuuuuuuuuBBuu",
      "uuuuuBBuuuuuuuuu",
      "uuuuuqquuuuuuuuu",
      "uuuuuuuuuuuuuuuu",
    ],
    [
      "uuuuuuuuuuuuuuuu",
      "uuuuuuBBuuuuuuuu",
      "uuuuuBwwBuuuuuuu",
      "uuuuuuuuuuuuuuuu",
      "uuBBuuuuuuuuqquu",
      "uBuuuuuuuuuuuuuu",
      "uuuuuuuuuuBBuuuu",
      "uuuuuuuuuBuuuuuu",
      "uuuuqquuuuuuuuuu",
      "uuuuuuuuuuuuBBuu",
      "uuuuuuuuuuuBwwBu",
      "uuuBBuuuuuuuuuuu",
      "uuBuuuuuuuuuuuuu",
      "uuuuuuuuuqquuuuu",
      "uuuuuuuuuuuuuuuu",
      "uuuuuuuuuuuuuuuu",
    ],
  ],
};

// 看板（16×16。props.png 下段と tiles-extra.png 末尾で共有）
// 元の 18 行版から柱 1 行・下影 1 行を削って 1 マス（16 ドット）に収めた版
const SIGN_16 = [
  "..kkkkkkkkkkkk..",
  ".kOOOOOOOOOOObk.",
  ".kOSSSSSSSSSSbk.",
  ".kOSbbbbbbSssbk.",
  ".kOSSSSSSSSssbk.",
  ".kOSbbbbSSsssbk.",
  ".kOSSSSSSssssbk.",
  ".kOSbbbbbbbssbk.",
  ".kOssssssssssbk.",
  ".kbbbbbbbbbbbbk.",
  "..kkkkkOobkkkk..",
  "......kOobk.....",
  "......kOobk.....",
  ".....:kOobk:....",
  "....::kbbbk::...",
  "...:::kkkkk:::..",
];

// --- 3.1b 追加タイル 16×16（8 種: 砂浜・空き地・屋根・建物の正面・扉・岩・生け垣・看板）---
// reserved-1〜6（1〜6）は一切使用しない。隣接タイルとシームレスに繋ぐ。
const TILES_EXTRA_16 = [
  // 0: 砂浜（beach）— 穏やかな風紋と貝殻粒。street(s) より明るく低コントラスト
  [
    "SSSSSSSSSSSSSSSS",
    "SSwwSSSSSSSSSSSS",
    "SSSSssSSSSSSSSSS",
    "SSSSSSSSSSwwSSSS",
    "SSSSSSSSSSSSssSS",
    "SSSSSSwSSSSSSSSS",
    "SSSSSSsSSSSSSSSS",
    "SSSSSSSSSSSSSSSS",
    "wSSSSSSSSSSSSSww",
    "ssSSSSSSSSSSSSSS",
    "SSSSSSSwwSSSSSSS",
    "SSSSSSSSSssSSSSS",
    "SSwSSSSSSSSSSSSS",
    "SSsSSSSSSSSSSwSS",
    "SSSSSSSSSSSSSsSS",
    "SSSSSSSSSSSSSSSS",
  ],
  // 1: 空き地（lot）— 整地された穏やかな土（t 地に 1 段差の s/b のみ。広い面でも点描が目立たない）
  [
    "tttttttttttttttt",
    "tttstttttttttttt",
    "tttsbttttttttttt",
    "ttttttttttsstttt",
    "tttttttttttbtttt",
    "tttttttttttttttt",
    "tstttttttttttttt",
    "tbttttttsttttttt",
    "ttttttttbbtttttt",
    "ttttttttttttttst",
    "ttttssttttttttbt",
    "tttttbtttttttttt",
    "tttttttttttstttt",
    "ttbtttttttttbttt",
    "tttttttssstttttt",
    "tttttttttbtttttt",
  ],
  // 2: 屋根（roof）— 4px 幅×4 枚 = 16px 均等周期のテラコッタ瓦（上下左右完全シームレス）
  [
    "ORRrRRRrORRrRRRr",
    "RRRrRRRrRRRrRRRr",
    "RRrrRRrrRRrrRRrr",
    "rrrrrrrrrrrrrrrr",
    "RrORRrRRRrORRrRR",
    "RrRRRrRRRrRRRrRR",
    "rrRRrrRRrrRRrrRR",
    "rrrrrrrrrrrrrrrr",
    "RRRrORRrRRRrORRr",
    "RRRrRRRrRRRrRRRr",
    "RRrrRRrrRRrrRRrr",
    "rrrrrrrrrrrrrrrr",
    "RrRRRrORRrRRRrOR",
    "RrRRRrRRRrRRRrRR",
    "rrRRrrRRrrRRrrRR",
    "rrrrrrrrrrrrrrrr",
  ],
  // 3: 建物の正面（facade）— 軒下の落ち影＋漆喰壁＋腰壁の石積み（左右・扉と接続）
  [
    "tttttttttttttttt",
    "ssssssssssssssss",
    "wwwwwwwwwwwwwwww",
    "SccccccsSccccccs",
    "SccccccsSccccccs",
    "SccccccsSccccccs",
    "SccccccsSccccccs",
    "SccccccsSccccccs",
    "ssssssssssssssss",
    "tSSSSSSstSSSSSSs",
    "tSccccSstSccccSs",
    "tSccccSstSccccSs",
    "tSccccSstSccccSs",
    "tSssssSstSssssSs",
    "tttttttttttttttt",
    "bbbbbbbbbbbbbbbb",
  ],
  // 4: 扉（door）— 建物の正面と左右端（左 S/t・右 s）を厳密に揃えた木製アーチ扉＋金ノブ＋石段
  [
    "tttttttttttttttt",
    "ssskkkkkkkkkksss",
    "wwkbbOOOOOObbkww",
    "SkbOoooOooooobks",
    "SkbOoooOooooobks",
    "SkbOoooOooooobks",
    "SkbOoooOooooobks",
    "SkbOoooOoooYobks",
    "ssbOoooOooooobks",
    "tSbOoooOooooobks",
    "tSbOoooOooooobks",
    "tSbOoooOooooobks",
    "tSbOoooOooooobks",
    "tSbbbbbbbbbbbbks",
    "ttkkkkkkkkkkkktt",
    "bbSccccccccccSbb",
  ],
  // 5: 岩（rock）— 海岸の石積み・岩塊（左上光 l、本体 q、割れ目影 p/d、段ごとの目地ずらし）
  [
    "plllllpdpplllllp",
    "plqqqqqpplqqqqqp",
    "pqqqqqqqpqqqqqqp",
    "pqqqqqpppqqqqqpp",
    "pqpppppppqpppppp",
    "ddddpddddddddpdd",
    "lllpdppllllllpdl",
    "qqqqpplqqqqqqpql",
    "qqqqpplqqqqqqpqq",
    "qqqqppqqqqqqppqq",
    "ppppppqqqqppppqq",
    "dddddpdddddddpdd",
    "plllllllpdpplllp",
    "plqqqqqqqpplqqqp",
    "pqqqqqppppqqqqpp",
    "dppppppppdpppppd",
  ],
  // 6: 生け垣（hedge）— 非対称な有機葉塊（4 方向接続で斜め縞・縦横継ぎ目が出ない設計）
  [
    "gegggggeggGGggge",
    "eGGgggeegGGgggfe",
    "gGGgggffgggggeee",
    "gggggeeegggggegg",
    "gggeegGGggeeggGG",
    "eeegGGggggggGGgg",
    "effgggggggeggggg",
    "geegggggeefgggge",
    "gggGGgggeeggggee",
    "ggGGgggeegGGggge",
    "egggggfegGGgggee",
    "eeggggeegggggeef",
    "gGGgggeeggggeeeg",
    "GGggggggggGgggee",
    "gggggeegGGgggeef",
    "gggeefegggggeefg",
  ],
  // 7: 看板（sign）— 16×16
  SIGN_16,
];

// --- 3.2 小物プロップ 16×32（木・花・街灯・看板）---
const PROPS_16 = [
  // Col 0: 木（16×32）左上光・葉塊クラスター・幹・接地影
  [
    "................",
    ".....eeeeee.....",
    "...eeGGggggge...",
    "..eGGGggggggge..",
    ".eGGGggGGgggge..",
    ".eGGggGGGGggge..",
    "eGGggGGggGgggee.",
    "eGggggggggggeef.",
    "egggggGGgggggefk",
    "eggggGGGGggggefk",
    "eeggGGggGgggeefk",
    ".eeegggggggeeffk",
    ".eGGGggggggeeffk",
    "eGGggggggggeeffk",
    "eggggggggggeeffk",
    "eegggegggggeeffk",
    ".eeefeeeggeeeffk",
    "..effffeeeefffk.",
    "...kfffffffffk..",
    "....kkkbbbkkk...",
    ".....kOobbbk....",
    ".....kOobbbk....",
    ".....kOobbbk....",
    ".....kOobbbk....",
    ".....kOobbbk....",
    "....kOoobbbbk...",
    "...:kOobbbbbk:..",
    "..::kbbkkbbbk::.",
    ".:::kkkkkkkkk::.",
    "..::::::::::::..",
    "....::::::::....",
    "................",
  ],
  // Col 1: 花（16×32、下揃え）
  [
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "........k1k.....",
    "..kYk..k1Y1k....",
    ".kYwYk..k1k.....",
    "..kYk...kgk.k5k.",
    "..kgk..kgGkk5w5k",
    ".kGggk.kgk..k5k.",
    ".kgggekgge..kgk.",
    "..keeeeegk.kgGk.",
    "..:keeeeek:kggk.",
    ".:::keek:::eek..",
    "..:::kk::::kk...",
    "....::::::::....",
    "................",
    "................",
    "................",
  ],
  // Col 2: 街灯（16×32）鉄柱＋暖かいランタン光＋接地影
  [
    "................",
    "................",
    "......kkkk......",
    ".....kllllk.....",
    "....kllllqqk....",
    "...kkkkkkkkkk...",
    "....k2YwwY2k....",
    "....k2YwwY2k....",
    "....k2YYYY2k....",
    "....k22YY22k....",
    "....kkkkkkkk....",
    ".....kllqqk.....",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    "......klqk......",
    ".....kllqqk.....",
    "....kllqqppk....",
    "....kqqppppk....",
    "...:kppppppk:...",
    "..::kkkkkkkk::..",
    "...::::::::::...",
    ".....::::::.....",
    "................",
    "................",
  ],
  // Col 3: 看板（16×32 の下段 16×16 に収める。上段 16 行は透明）
  [...Array.from({ length: 16 }, () => "................"), ...SIGN_16],
];

// --- 3.4 時計塔 48×64 × 6 状態（0〜5 段）---
// 各段を編集しやすいモジュール式ピクセルグリッドで構築（すべて文字列配列へ展開）
function buildClocktower16(stage) {
  const g = blankGrid(48, 64, ".");

  // 土台の接地影と敷石（全段共通）
  for (let x = 5; x <= 42; x++) g[60][x] = ":";
  for (let x = 3; x <= 44; x++) {
    g[58][x] = ":";
    g[59][x] = ":";
  }
  // 敷石プレート (y=52..58, x=6..41)
  stampRect(g, 6, 52, 36, 7, "c");
  stampRect(g, 6, 52, 36, 1, "k");
  stampRect(g, 6, 58, 36, 1, "k");
  stampRect(g, 6, 52, 1, 7, "k");
  stampRect(g, 41, 52, 1, 7, "k");
  stampRect(g, 7, 53, 34, 1, "w");
  stampRect(g, 7, 57, 34, 1, "t");
  for (let x = 12; x < 41; x += 6) {
    g[54][x] = "s";
    g[55][x] = "s";
    g[56][x] = "t";
  }

  // Stage 0: 建設予定地（木の杭＋縄＋積み上げ待機中の石材）
  if (stage === 0) {
    // 縄
    for (let x = 11; x <= 36; x++) {
      g[49][x] = x % 2 === 0 ? "Y" : "O";
    }
    // 4 本の木杭
    for (const sx of [9, 36]) {
      stampRect(g, sx, 46, 3, 9, "k");
      stampRect(g, sx + 1, 47, 1, 7, "O");
      g[53][sx + 1] = "b";
    }
    // 小さな石材の山
    stampGrid(g, 16, 49, [
      "..kkkkkk...",
      ".kSSSSssk..",
      "kkSssssskk.",
      "kSSssktsssk",
      "kssssktsssk",
      "kkkkkkkkkkk",
    ]);
    // 立て札（建設予定）
    stampGrid(g, 29, 46, [
      ".kkkkkk.",
      "kOOOOObk",
      "kOSbbsbk",
      "kOssssbk",
      "kkkkkkkk",
      "...kOk..",
      "...kOk..",
      "...kOk..",
    ]);
    return finalizeGrid(g);
  }

  // 共通: 石積み段を描くヘルパ（左上光・右影・石目地）
  const drawTier = (x, y, w, h, hasWindow = false) => {
    stampRect(g, x, y, w, h, "s");
    // 外枠
    stampRect(g, x, y, w, 1, "k");
    stampRect(g, x, y + h - 1, w, 1, "k");
    stampRect(g, x, y, 1, h, "k");
    stampRect(g, x + w - 1, y, 1, h, "k");
    // 上面ハイライト帯
    stampRect(g, x + 1, y + 1, w - 2, 1, "S");
    // 左側ハイライト
    stampRect(g, x + 1, y + 1, 2, h - 2, "S");
    // 右側シェード
    stampRect(g, x + w - 4, y + 1, 3, h - 2, "t");
    stampRect(g, x + w - 2, y + 2, 1, h - 3, "b");
    // 水平レンガ目地
    for (let ry = y + 4; ry < y + h - 2; ry += 4) {
      for (let rx = x + 1; rx < x + w - 1; rx++) g[ry][rx] = "t";
      const shift = ((ry - y) / 4) % 2 === 0 ? 4 : 7;
      for (let rx = x + shift; rx < x + w - 2; rx += 6) {
        for (let dy = 1; dy <= 3 && ry + dy < y + h - 1; dy++) g[ry + dy][rx] = "t";
      }
    }
    if (hasWindow) {
      const wx = x + Math.floor(w / 2) - 2;
      const wy = y + 3;
      stampGrid(g, wx, wy, [
        ".kkk.",
        "kBpdk",
        "kqudk",
        "kppdk",
        "ktttk",
        "kkkkk",
      ]);
    }
  };

  // 足場（未完成段の上に乗る木組み）
  const drawScaffold = (x, y, w) => {
    // 縦の丸太
    for (const px of [x + 1, x + w - 3]) {
      stampRect(g, px, y - 6, 2, 7, "k");
      for (let py = y - 5; py < y; py++) g[py][px] = "O";
    }
    // 横板
    stampRect(g, x - 1, y - 3, w + 2, 3, "k");
    stampRect(g, x, y - 2, w, 1, "O");
  };

  // 1 段目（y=42..54, w=28, x=10）+ アーチ扉
  if (stage >= 1) {
    drawTier(10, 42, 28, 13, false);
    // アーチ入口扉
    stampGrid(g, 19, 45, [
      "..kkkkkk..",
      ".kbbOObbk.",
      "kbOooooobk",
      "kbOooooobk",
      "kbOooYbobk",
      "kbOooooobk",
      "kbOooooobk",
      "kbbbbbbbbk",
      "kkkkkkkkkk",
    ]);
    if (stage === 1) drawScaffold(11, 42, 26);
  }

  // 2 段目（y=32..43, w=24, x=12）+ 小窓
  if (stage >= 2) {
    drawTier(12, 32, 24, 11, true);
    // コーニス飾り帯
    stampRect(g, 11, 42, 26, 2, "k");
    stampRect(g, 12, 42, 24, 1, "c");
    if (stage === 2) drawScaffold(13, 32, 22);
  }

  // 3 段目（y=22..33, w=22, x=13）+ 窓
  if (stage >= 3) {
    drawTier(13, 22, 22, 11, true);
    stampRect(g, 12, 32, 24, 2, "k");
    stampRect(g, 13, 32, 22, 1, "c");
    if (stage === 3) drawScaffold(14, 22, 20);
  }

  // 4 段目（時計室 y=11..23, w=20, x=14）
  if (stage >= 4) {
    drawTier(14, 11, 20, 12, false);
    stampRect(g, 13, 22, 22, 2, "k");
    stampRect(g, 14, 22, 20, 1, "c");
    if (stage === 4) {
      // 未完成の時計枠（空洞）＋木組み小屋組
      stampGrid(g, 19, 13, [
        "..kkkkkk..",
        ".kppppppk.",
        "kpddddpppk",
        "kpddddpppk",
        "kpddddpppk",
        "kpddddpppk",
        ".kppppppk.",
        "..kkkkkk..",
      ]);
      // 屋根の木骨（隙間が見える骨組み）
      stampGrid(g, 14, 5, [
        "........kkkk........",
        "......kkObbkk.......",
        "....kkOb..bOkk......",
        "..kkOb..kO..bOkk....",
        ".kOb....kO....bOk...",
        "kObbbbbbbbbbbbbbOk..",
      ]);
    }
  }

  // 5 段目: 完成（文字盤＋針＋赤い切妻屋根＋金の風見鶏＋温かい窓灯り）
  if (stage === 5) {
    // 文字盤（クリーム＋金枠＋くっきり 12:15 の L 字針）
    stampGrid(g, 18, 12, [
      "...kkkkkk...",
      "..kYYYYYYk..",
      ".kYwwwwwwYk.",
      "kYwwwkkwwwYk",
      "kYwwwkwwwwYk",
      "kYwwwkkkkwYk",
      "kYwwwRwwwwYk",
      ".kYwwwwwwYk.",
      "..kYYYYYYk..",
      "...kkkkkk...",
    ]);
    // 2・3 段目の窓に温かい明かり
    stampRect(g, 23, 26, 2, 2, "Y");
    stampRect(g, 23, 36, 2, 2, "Y");
    // 切妻テラコッタ屋根＋金の尖塔（y=0..12）
    stampGrid(g, 11, 0, [
      "............kk............",
      "...........kYYk...........",
      "............kk............",
      "...........kYYk...........",
      "..........kRRRRk..........",
      ".........kRRRRrrk.........",
      "........kR1RRRrrrk........",
      ".......kR1RRRRrrrrk.......",
      "......kRRRRRRRrrrrrk......",
      ".....kR1RRRRRRrrrrrrk.....",
      "....kRRRRRRRRRrrrrrrrk....",
      "...kRRRRRRRRRRrrrrrrrrk...",
      "..kkkkkkkkkkkkkkkkkkkkkk..",
    ]);
  }

  return finalizeGrid(g);
}

// --- 3.5 UI アセット 16px（128×48: 9-slice 枠・ボタン・吹き出し・しっぽ + スタンプ 4 種）---

// 24×24 の 9-slice 枠を生成するヘルパ（角 1px 欠け・3 層ベベル）
function makeNineSlicePanel(w, h, { border, hi, fill, shade, lip = null, lipBottom = 0, pressed = false }) {
  const g = blankGrid(w, h, ".");
  const topY = pressed ? 2 : 0;
  const botY = h - 1;
  for (let y = topY; y <= botY; y++) {
    for (let x = 0; x < w; x++) {
      const corner =
        (x === 0 && y === topY) ||
        (x === w - 1 && y === topY) ||
        (x === 0 && y === botY) ||
        (x === w - 1 && y === botY);
      if (corner) continue;
      const isOuter = x === 0 || x === w - 1 || y === topY || y === botY;
      const isCornerPin =
        (x === 1 && y === topY + 1) ||
        (x === w - 2 && y === topY + 1) ||
        (x === 1 && y === botY - 1) ||
        (x === w - 2 && y === botY - 1);
      if (isOuter || isCornerPin) {
        g[y][x] = border;
      } else if (lip && y >= botY - lipBottom) {
        g[y][x] = lip;
      } else if (y === topY + 1 || x === 1) {
        g[y][x] = pressed ? shade : hi;
      } else if (y === botY - 1 - lipBottom || x === w - 2) {
        g[y][x] = pressed ? hi : shade;
      } else {
        g[y][x] = fill;
      }
    }
  }
  return finalizeGrid(g);
}

const UI_PANEL_DARK = makeNineSlicePanel(24, 24, {
  border: "k",
  hi: "l",
  fill: "d",
  shade: "m",
});

const UI_BUTTON_NORMAL = makeNineSlicePanel(24, 24, {
  border: "k",
  hi: "w",
  fill: "S",
  shade: "s",
  lip: "t",
  lipBottom: 2,
});

const UI_BUTTON_PRESSED = makeNineSlicePanel(24, 24, {
  border: "k",
  hi: "S",
  fill: "s",
  shade: "t",
  pressed: true,
});

const UI_BUBBLE = makeNineSlicePanel(24, 24, {
  border: "k",
  hi: "w",
  fill: "w",
  shade: "c",
});

// 16×16 吹き出しのしっぽ（上端が吹き出し下枠とシームレスに結合）
const UI_BUBBLE_TAIL = [
  "....kwwwwwwk....",
  "....kwwwwwck....",
  ".....kwwwck.....",
  ".....kwwck......",
  "......kwck......",
  "......kck.......",
  ".......k........",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
];

// 16×16 ドット絵スタンプ 4 種（wave / thumbsup / laugh / party）
const STAMPS_16 = [
  // 0: wave（手を振る）
  [
    "................",
    "..Y...kk........",
    ".Y...kSSk.kk....",
    "....kSskSkSSk...",
    "..kkSskSSkSskY..",
    ".kSSkSkSSkSsk.Y.",
    ".kSskSSSSSSsk...",
    "..kSSSSSSSSsk...",
    "..kSSSSSSSSsk...",
    "...kSSSSSSssk...",
    "...kSSSSsssk....",
    "....kSSsssk.....",
    "....kssssk......",
    ".....kkkk.......",
    "................",
    "................",
  ],
  // 1: thumbsup（いいね）
  [
    "................",
    ".......kkk......",
    "......kSSSk.....",
    "......kSSsk.....",
    ".....kSSSsk.....",
    "....kSSSSsk.....",
    ".kkkkSSSSkkkk...",
    "k444kSSSSSSsk...",
    "k4B4kSSsssssk...",
    "k444kSSSSSSsk...",
    "k4q4kSSsssssk...",
    "k4q4kSSSSSSsk...",
    "kqqqksssssssk...",
    ".kkkkkkkssssk...",
    "........kkkk....",
    "................",
  ],
  // 2: laugh（わらう）
  [
    "................",
    "....kkkkkkkk....",
    "..kkYYYYYYYYkk..",
    ".kYYwwYYYYYYYYk.",
    ".kYwwYYYYYYYYYk.",
    "kYYkkYYYYYYkkYYk",
    "kYkYYkYYYYkYYkYk",
    "kBYYYYYYYYYYYYBk",
    "kBBkwwwwwwwwkBBk",
    "kBYkRRwwwwRRkYBk",
    ".kYkRRRRRRRRkYk.",
    ".kYYkRRRRRRkYYk.",
    "..kkYYkkkkYYkk..",
    "....kkkkkkkk....",
    "................",
    "................",
  ],
  // 3: party（おめでとうクラッカー）
  [
    "................",
    "........1...4...",
    "......Y...3...Y.",
    ".....5..4...1...",
    ".......k3k..6...",
    "......kYY1k.....",
    ".....kYwwYYk....",
    "....kY1YwwYYk...",
    "....k11YYwwYk...",
    "...kY111YYwk....",
    "...kYY111Yk.....",
    "..kYYY11Yk......",
    "..kYYYYYk.......",
    ".kYYkkkk........",
    ".kkk............",
    "................",
  ],
];

// --- 3.4 速報モニター筐体（80×64 = 5×4 マス）---
// 画面部分は crt-bg(n)、脚・台座・接地影つき。右下ベゼルに点滅ランプ用の小さな点を 1 つ置く。
function buildMonitor16() {
  const g = blankGrid(80, 64, ".");

  // 1. 接地影（脚の下から横いっぱいに薄く敷く）
  for (let x = 6; x <= 73; x++) g[61][x] = ":";
  for (let x = 4; x <= 75; x++) {
    g[60][x] = ":";
    g[62][x] = ":";
  }
  for (let x = 8; x <= 71; x++) g[63][x] = ":";

  // 2. 2 本の脚＋石鉄台座（x=15..19, x=60..64, y=49..60）
  for (const lx of [15, 60]) {
    // 支柱
    stampRect(g, lx, 49, 5, 11, "k");
    stampRect(g, lx + 1, 50, 1, 9, "l");
    stampRect(g, lx + 2, 50, 1, 9, "q");
    stampRect(g, lx + 3, 50, 1, 9, "p");
    // 筐体直下の落ち影
    stampRect(g, lx + 1, 50, 3, 2, "d");
    // 足元台座（少し広め）
    stampRect(g, lx - 2, 58, 9, 4, "k");
    stampRect(g, lx - 1, 59, 7, 1, "l");
    stampRect(g, lx - 1, 60, 7, 1, "p");
  }

  // 3. 本体筐体（x=1..78, y=1..50、角 1px 欠け＋3 層ベベル）
  const left = 1;
  const right = 78;
  const top = 1;
  const bottom = 50;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const corner =
        (x === left && y === top) ||
        (x === right && y === top) ||
        (x === left && y === bottom) ||
        (x === right && y === bottom);
      if (corner) continue;
      const isOuter = x === left || x === right || y === top || y === bottom;
      const isPin =
        (x === left + 1 && y === top + 1) ||
        (x === right - 1 && y === top + 1) ||
        (x === left + 1 && y === bottom - 1) ||
        (x === right - 1 && y === bottom - 1);
      if (isOuter || isPin) g[y][x] = "k";
      else if (y === top + 1 || x === left + 1) g[y][x] = "l";
      else if (y === bottom - 1 || x === right - 1) g[y][x] = "p";
      else if (y === bottom - 2) g[y][x] = "p";
      else g[y][x] = "q";
    }
  }

  // 筐体四隅の小さなリベット（留め具）
  g[3][3] = "m";
  g[3][76] = "m";
  g[47][3] = "m";

  // 4. 画面の凹みベゼル（x=5..74, y=5..44）
  stampRect(g, 5, 5, 70, 40, "d");
  // 凹みの内影（上・左は濃く、下・右はわずかに明るく）
  stampRect(g, 5, 5, 70, 1, "k");
  stampRect(g, 5, 5, 1, 40, "k");
  stampRect(g, 6, 44, 69, 1, "m");
  stampRect(g, 74, 6, 1, 39, "m");

  // 5. 画面本体（crt-bg: n, x=6..73, y=6..43 = 68×38 px）
  stampRect(g, 6, 6, 68, 38, "n");

  // 6. 点滅ランプ用の小さな点 1 つ（右下ベゼル: x=71..72, y=46..47）
  stampRect(g, 70, 45, 4, 4, "d");
  stampRect(g, 71, 46, 2, 2, "v");

  return finalizeGrid(g);
}

// ============================================================================
// 4. 出力処理（案 A: a-16-db32）
// ============================================================================

function writePng(filePath, canvas) {
  writeFileSync(filePath, encodePngRgba(canvas.width, canvas.height, canvas.data));
}

function buildPaletteAssets(outDir, option) {
  const cols = 8;
  const rows = Math.ceil(option.palette.length / cols);
  const sw = 16;
  const canvas = makeCanvas(cols * sw, rows * sw);
  const colorsJson = option.palette.map((c, idx) => {
    const rgb = hexToRgb(c.hex);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    for (let dy = 0; dy < sw; dy++) {
      for (let dx = 0; dx < sw; dx++) {
        setPx(canvas, col * sw + dx, row * sw + dy, [...rgb, 255]);
      }
    }
    return {
      index: idx,
      char: c.char,
      name: c.name,
      hex: c.hex,
      rgb,
    };
  });
  writePng(join(outDir, "palette.png"), canvas);
  writeFileSync(
    join(outDir, "palette.json"),
    `${JSON.stringify(
      {
        id: option.id,
        label: option.label,
        tileSize: option.tileSize,
        colorCount: colorsJson.length,
        colors: colorsJson,
      },
      null,
      2,
    )}\n`,
  );
}

function buildOption(option) {
  const outDir = join(ROOT, option.id);
  mkdirSync(outDir, { recursive: true });
  const colorMap = buildCharMap(option);
  const T = option.tileSize;

  // 1. palette.png & palette.json
  buildPaletteAssets(outDir, option);

  // 2. tiles.png (6 cols × 2 rows)
  const tileKinds = ["grass", "street", "plaza", "floor", "wall", "water"];
  const tilesCanvas = makeCanvas(tileKinds.length * T, 2 * T);
  tileKinds.forEach((kind, col) => {
    drawGrid(tilesCanvas, col * T, 0, TILES_16[kind][0], colorMap, `${option.id}:tile:${kind}:0`);
    drawGrid(tilesCanvas, col * T, T, TILES_16[kind][1], colorMap, `${option.id}:tile:${kind}:1`);
  });
  writePng(join(outDir, "tiles.png"), tilesCanvas);

  // 2b. tiles-extra.png (8 cols × 1 row = 128×16: 砂浜・空き地・屋根・建物の正面・扉・岩・生け垣・看板)
  const extraCanvas = makeCanvas(TILES_EXTRA_16.length * T, T);
  TILES_EXTRA_16.forEach((grid, col) => {
    drawGrid(extraCanvas, col * T, 0, grid, colorMap, `${option.id}:tile-extra:${col}`, RESERVED_CHARS);
  });
  writePng(join(outDir, "tiles-extra.png"), extraCanvas);

  // 3. props.png (4 cols × 1 row, each cell 16×32)
  const propsCanvas = makeCanvas(T * 4, T * 2);
  PROPS_16.forEach((grid, i) => {
    drawGrid(propsCanvas, i * T, 0, grid, colorMap, `${option.id}:prop:${i}`, i === 3 ? RESERVED_CHARS : null);
  });
  writePng(join(outDir, "props.png"), propsCanvas);

  // 4. clocktower.png (6 stages × 1 row, each stage 48×64)
  const tw = T * 3;
  const th = T * 4;
  const towerCanvas = makeCanvas(tw * 6, th);
  for (let stage = 0; stage <= 5; stage++) {
    drawGrid(towerCanvas, stage * tw, 0, buildClocktower16(stage), colorMap, `${option.id}:tower:${stage}`);
  }
  writePng(join(outDir, "clocktower.png"), towerCanvas);

  // 4b. monitor.png (80×64 = 5×4 tiles)
  const monitorCanvas = makeCanvas(T * 5, T * 4);
  drawGrid(monitorCanvas, 0, 0, buildMonitor16(), colorMap, `${option.id}:monitor`, RESERVED_CHARS);
  writePng(join(outDir, "monitor.png"), monitorCanvas);

  // 5. ui.png (128×48)
  // Row 0 (y=0..23): 9-slice panel(0,0) / btn-normal(24,0) / btn-pressed(48,0) / bubble(72,0) / tail(96,0)
  // Row 1 (y=24..39): 4 stamps (16×16)
  const uiCanvas = makeCanvas(128, 48);
  drawGrid(uiCanvas, 0, 0, UI_PANEL_DARK, colorMap, `${option.id}:ui:panel`);
  drawGrid(uiCanvas, 24, 0, UI_BUTTON_NORMAL, colorMap, `${option.id}:ui:btn`);
  drawGrid(uiCanvas, 48, 0, UI_BUTTON_PRESSED, colorMap, `${option.id}:ui:btn-pressed`);
  drawGrid(uiCanvas, 72, 0, UI_BUBBLE, colorMap, `${option.id}:ui:bubble`);
  drawGrid(uiCanvas, 96, 0, UI_BUBBLE_TAIL, colorMap, `${option.id}:ui:tail`);
  STAMPS_16.forEach((grid, i) => {
    drawGrid(uiCanvas, i * T, 24, grid, colorMap, `${option.id}:stamp:${i}`);
  });
  writePng(join(outDir, "ui.png"), uiCanvas);

  console.log(`generated ${option.id}/ (${option.palette.length} colors, tile=${T}px)`);
}

// パレットに純黒・純白が混入していないか事前チェック
for (const opt of OPTIONS) {
  for (const c of opt.palette) {
    const lower = c.hex.toLowerCase();
    if (lower === "#000000" || lower === "#ffffff") {
      throw new Error(`Forbidden pure black/white in ${opt.id}: ${c.hex}`);
    }
  }
  buildOption(opt);
}
console.log("Option a-16-db32 built successfully.");
