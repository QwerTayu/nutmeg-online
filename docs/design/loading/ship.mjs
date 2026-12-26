// 船の絵（ship.png）。水面より下は描かない。draw.mjs から呼ぶ。
import { TO, WATERLINE, from, light, ship } from "./at-sea.mjs";
import { linear, savePng, surface, toScreen } from "./trace.mjs";

// 1 ボクセルを 3 px で描き、1 点を縦横 5 つに分けて数える。
const PX = 3, SS = 5, width = 190 * PX, height = 196 * PX;
// 船尾の灯り。町の街灯のにじみと同じ色で、まわりを照らす。
const LANTERN = [-0.5, 45.5, -59.5], WARM = linear("#ffb257"), POWER = 9 * 0.45;
function warmth(at, normal, albedo) {
  const d = LANTERN.map((v, k) => v - at[k]), far = Math.hypot(...d), facing = Math.max(0, (normal[0] * d[0] + normal[1] * d[1] + normal[2] * d[2]) / far);
  const share = (Math.max(0, 1 - far / 90) ** 2 / (1 + (far / 14) ** 2)) * POWER;
  return albedo.map((v, k) => v * WARM[k] * share * (0.35 + 0.65 * facing));
}

const pixels = new Uint8ClampedArray(width * height * 4);
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  const sum = [0, 0, 0];
  let seen = 0;
  for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
    const start = from((x + (i + 0.5) / SS - width / 2) / PX, -(y + (j + 0.5) / SS - height / 2) / PX), found = ship.hit(start, TO);
    if (found === null || found.t > (WATERLINE - start[1]) / TO[1]) continue;
    const { color, glow, at, normal } = surface(ship, light, found, start, TO);
    const add = glow === null ? warmth(at, normal, found.item.shape.colors[found.id]) : [0, 0, 0];
    (glow ?? color).forEach((v, k) => { sum[k] += toScreen(v + add[k]); });
    seen++;
  }
  if (seen > 0) pixels.set([...sum.map((v) => (v / seen) * 255), (seen / (SS * SS)) * 255], (y * width + x) * 4);
}
savePng("ship.png", width, height, pixels);
