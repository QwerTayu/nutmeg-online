import { colorHex, roleHex } from "@nutmeg/shared";
import { CanvasTexture, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { color, hash } from "./grid";

// 文字の面。canvas に描いて、three.js の絵にする。見本（docs/design/voxel/src/news.js）を写したもの。
// 絵は呼ぶたびに新しく作る。描き直すときは、前の絵と材質を dispose する。
export function text(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export const font = (weight: number, size: number): string => `${weight} ${size}px "Hiragino Sans","Noto Sans JP",sans-serif`;

// 板 5 枚と、木目・継ぎ目の色。1 枚目のほかは、見本の色が design-tokens にないので、いちばん近い素材の段を使う。
const stage = (name: string) => `#${color(name).getHexString()}`;
const PLANKS = [roleHex("board-bg"), stage("ochre:1.25"), stage("ochre:1.75"), stage("cream:1"), roleHex("board-bg")];
const GRAIN = stage("ochre:0.75"), SEAM = stage("timber:1.25");

// 文字の面の大きさ（canvas の px）と、板 1 枚の高さ。文は、2 枚目の板から、板 1 枚に 1 行ずつ書く。
export const FACE = { width: 620, height: 340, plank: 68 } as const;
// 文字の面の、町の中での大きさ（ボクセル）。
export const FACE_VOXELS = { width: 62, height: 34 } as const;

// 文字の面の、文を書く前の絵: 板 5 枚と、左上の「速報」の札。字の書体も決める。
export function drawPlanks(g: CanvasRenderingContext2D): void {
  PLANKS.forEach((plank, r) => {
    g.fillStyle = plank;
    g.fillRect(0, r * 68, 620, 68);
    g.fillStyle = GRAIN;
    for (let i = 0; i < 9; i++) g.fillRect(Math.floor(hash(i, r, 1) * 50) * 10, r * 68 + 10 + Math.floor(hash(i, r, 2) * 4) * 10, 60 + Math.floor(hash(i, r, 3) * 14) * 10, 10);
    g.fillStyle = SEAM;
    g.fillRect(0, r * 68 + 62, 620, 6);
  });
  g.fillStyle = colorHex("roof-base");
  g.fillRect(22, 14, 132, 50);
  g.fillStyle = colorHex("cream-light");
  g.font = font(700, 38);
  g.fillText("速報", 50, 53);
}

// i 行目の文。mark を付けると、行の頭に四角の印を描く。
export function drawLine(g: CanvasRenderingContext2D, line: string, i: number, mark = true): void {
  g.fillStyle = roleHex("board-text");
  g.fillText(line, 62, 122 + i * 68);
  if (!mark) return;
  g.fillStyle = roleHex("board-mark");
  g.fillRect(26, 98 + i * 68, 18, 18);
}

// 速報の掲示板（pieces.ts の board）の文字の面。木の板に墨で書く。board を solidify した形に、そのまま add する
export function news(lines: readonly string[] = ["港に荷が 3 つ届いた", "工房に新しい品が並んだ", "鐘楼が最後の段まで建った"]): Mesh<PlaneGeometry, MeshLambertMaterial> {
  return newsFace(text(FACE.width, FACE.height, g => {
    drawPlanks(g);
    lines.forEach((line, i) => drawLine(g, line, i));
  }));
}

// 昼の、文字の面の光り方。見本と同じ値。
export const NEWS_GLOW = 0.12;
// 描いた絵を貼った、文字の面。
export function newsFace(map: CanvasTexture): Mesh<PlaneGeometry, MeshLambertMaterial> {
  const m = new Mesh(new PlaneGeometry(FACE_VOXELS.width, FACE_VOXELS.height), new MeshLambertMaterial({ name: "news", map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: NEWS_GLOW }));
  m.position.set(0, 39, 2.1);
  m.receiveShadow = true;
  return m;
}
