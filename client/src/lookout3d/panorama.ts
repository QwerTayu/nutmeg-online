import type { WebGLRenderer } from "three";
import { south } from "./turn";

const WIDTH = 6144,
  HEIGHT = WIDTH / 6,
  SLICE = WIDTH / 8;
const STEP = (Math.PI * 2) / WIDTH;

// 縦の画角 90 度、横は 45 度より少し広く描く。端ほど水平距離が短い分、縦に伸ばして読む。
export function column(x: number) {
  const offset = (x + 0.5 - SLICE / 2) * STEP;
  return { u: Math.floor(512 + 1024 * Math.tan(offset)), scale: 1024 / Math.cos(offset) };
}
export function slope(y: number) {
  return Math.tan((y + 0.5 - HEIGHT / 2) * STEP + (south().pitch * Math.PI) / 180);
}

// 水平に向けた 8 枚を経緯度の絵に直す。画素の中心から方角を逆算するので、北をまたいでも間隔が変わらない。
export function panorama(renderer: WebGLRenderer, draw: (yaw: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d")!;
  renderer.setPixelRatio(1);
  renderer.setSize(1024, 2048);
  const source = document.createElement("canvas");
  source.width = 1024;
  source.height = 2048;
  const read = source.getContext("2d", { willReadFrequently: true })!;
  const image = context.createImageData(canvas.width, canvas.height);
  const slopes = Array.from({ length: HEIGHT }, (_, y) => slope(y));
  for (let i = 0; i < 8; i++) {
    draw(i * 45 + 22.5);
    read.drawImage(renderer.domElement, 0, 0);
    const pixels = read.getImageData(0, 0, 1024, 2048).data;
    for (let x = 0; x < SLICE; x++) {
      const { u, scale } = column(x);
      for (let y = 0; y < canvas.height; y++) {
        const v = Math.floor(1024 + scale * slopes[y]!);
        const from = (v * 1024 + u) * 4,
          to = (y * canvas.width + i * SLICE + x) * 4;
        for (let c = 0; c < 4; c++) image.data[to + c] = pixels[from + c]!;
      }
    }
  }
  context.putImageData(image, 0, 0);
  for (let quality = 90; quality >= 5; quality -= 5) {
    const url = canvas.toDataURL("image/webp", quality / 100);
    if (url.startsWith("data:image/webp;") && (url.length * 3) / 4 <= 400000) return url.split(",")[1];
  }
  throw new Error("400 KB に収まりません");
}
