import type Phaser from "phaser";
import { expect, it, vi } from "vitest";
import { arenaInside } from "./arena-inside";
import { drawArena } from "./arena";
import { arenaOutside } from "./arena-outside";
import type { Rect } from "./arena-paint";

vi.mock("phaser", () => ({ default: { Textures: { FilterMode: { NEAREST: 1 } } } }));

function picture(draw: (rect: Rect) => void, size: number) {
  const pixels = new Array<string | undefined>(size * size);
  draw((x, y, w, h, color, alpha = 1) => {
    if (
      ![x, y, w, h].every(Number.isInteger) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0 ||
      x + w > size ||
      y + h > size
    ) {
      throw new Error(`塗る範囲が不正です ${[x, y, w, h]}`);
    }
    for (let j = y; j < y + h; j++) {
      if (alpha === 1) {
        pixels.fill(color, j * size + x, j * size + x + w);
        continue;
      }
      for (let i = x; i < x + w; i++) {
        const p = j * size + i;
        pixels[p] = `${pixels[p]}+${color}@${alpha}`;
      }
    }
  });
  return pixels;
}

it("闘技場の中は 336×336 ドットに収まり、描き直しても同じ絵になる", () => {
  const pixels = picture(arenaInside, 336);
  expect(pixels.includes(undefined)).toBe(false);
  expect(picture(arenaInside, 336)).toEqual(pixels);
});

it("舞台・床・門と、通路の両わきの壁を見本の位置に描く", () => {
  const pixels = picture(arenaInside, 336);
  const dot = (x: number, y: number) => pixels[y * 336 + x];
  const center = (x: number, y: number) => dot(x * 16 + 8, y * 16 + 8);
  expect(center(0, 0)).toBe("ink-deep");
  expect(center(10, 4)).toBe("earth-shade");
  expect(center(10, 10)).toBe("coral-soft");
  expect(center(10, 20)).toBe("roof-base");
  expect(center(10, 16)).toBe("sand-base");
  for (const x of [8, 12]) expect(center(x, 16)).toBe("cream-mid");
  // 壁の北端から先は、通路の目地が石の帯まで続く。
  for (const x of [140, 195]) {
    expect(dot(x, 239)).toBe("cream-mid");
    expect(dot(x, 240)).toBe("sand-base");
    expect(dot(x, 248)).toBe("cream-mid");
  }
});

it("外は 144×144 ドットに収まり、南端の中央 1 マスが門になる", () => {
  const pixels = picture(arenaOutside, 144);
  expect(pixels.includes(undefined)).toBe(false);
  expect(picture(arenaOutside, 144)).toEqual(pixels);
  const row = pixels.slice(136 * 144, 137 * 144);
  expect(row.slice(64, 80)).toEqual(Array(16).fill("ink-deep"));
  expect(row[63]).toBe("wood-deep");
  expect(row[80]).toBe("wood-deep");
});

it("地図を描き直すときは内外それぞれのテクスチャを使い回す", () => {
  const keys = new Set<string>();
  const refresh = vi.fn();
  const setFilter = vi.fn();
  const createCanvas = vi.fn((key: string, width: number, height: number) => {
    keys.add(key);
    expect(width).toBe(height);
    return { context: { fillRect() {} }, refresh, setFilter };
  });
  const setScale = vi.fn();
  const image = vi.fn(() => ({ setOrigin: () => ({ setScale }) }));
  const textures = { exists: (key: string) => keys.has(key), createCanvas };
  for (const inside of [true, false, true, false]) {
    drawArena({ textures, add: { image } } as unknown as Phaser.Scene, 32, 64, inside);
  }
  expect(createCanvas.mock.calls.map(([, width]) => width)).toEqual([336, 144]);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(setFilter.mock.calls).toEqual([[1], [1]]);
  const [inside, outside] = keys;
  expect(image.mock.calls).toEqual([
    [32, 64, inside], [32, 64, outside], [32, 64, inside], [32, 64, outside],
  ]);
  expect(setScale.mock.calls).toEqual([[2], [2], [2], [2]]);
});
