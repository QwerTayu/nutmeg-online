// 港の絵。下地（<name>-base.png）と、灯りだけの絵（<name>-lamps.png。水に映る分も）に分けて書く。使い方と引数は draw.mjs にある。
// x0〜x1・y0〜y1 は、390×844 の画面で見たときの px。s はその何倍の細かさで描くか、ss は 1 点を縦横いくつに分けて数えるか。
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { land, town } from "./town.mjs";
import { LIGHT, T, lambert, mix, savePng, surface, toScreen } from "./trace.mjs";

const JOBS = 4;
// カメラ。沖の高いところから、桟橋の奥を見る。HORIZON は、水平線の高さ（px）。
const YAW = 0.35, TARGET = [400, 600], DISTANCE = 1932, EYE = 227, FOCAL = 1159, HORIZON = 250, WATER = -9;
const FORWARD = [Math.sin(YAW), 0, -Math.cos(YAW)], RIGHT = [Math.cos(YAW), 0, Math.sin(YAW)];
const CAMERA = [TARGET[0] - FORWARD[0] * DISTANCE, EYE, TARGET[1] - FORWARD[2] * DISTANCE];

const options = isMainThread ? { fogN: 1700, fogF: 4200, trees: 1, flat: 0, ...JSON.parse(process.argv[2]) } : workerData.options;
const { name, part, x0, x1, y0, y1, s, ss, reflect, fade, fogN, fogF } = options;
const width = Math.round((x1 - x0) * s), height = Math.round((y1 - y0) * s);

if (isMainThread) {
  const base = new Uint8ClampedArray(width * height * 4), lamps = new Uint8ClampedArray(base.length), stride = width * 4;
  await Promise.all(Array.from({ length: JOBS }, (_, job) => new Promise((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: { options, job } }).on("error", reject).on("message", (drawn) => {
      drawn.rows.forEach((y, i) => {
        base.set(drawn.base.subarray(i * stride, (i + 1) * stride), y * stride);
        lamps.set(drawn.lamps.subarray(i * stride, (i + 1) * stride), y * stride);
      });
      resolve();
    });
  })));
  savePng(`${name}-base.png`, width, height, base);
  savePng(`${name}-lamps.png`, width, height, lamps);
} else {
  const world = town(part, options.trees), rows = [];
  for (let y = workerData.job; y < height; y += JOBS) rows.push(y);
  const base = new Uint8ClampedArray(rows.length * width * 4), lamps = new Uint8ClampedArray(base.length);
  const fog = (color, t) => mix(color, LIGHT.fog, Math.max(0, Math.min(1, (t - fogN) / (fogF - fogN))));
  // 見えるものの色 color と、灯りなら、その明るさ glow。water より遠ければ（水面の下なら）null。
  const see = (from, to, water) => {
    const found = world.hit(from, to), soil = land(world, from, to, found?.t ?? 9000);
    if (soil !== null && soil.t < water) {
      const at = from.map((v, k) => v + to[k] * soil.t + soil.normal[k] * 0.05);
      return { color: fog(lambert(LIGHT, soil.albedo, soil.normal, world.hit(at, LIGHT.sun, 3000, true) === null ? 1 : 0), soil.t) };
    }
    if (found === null || found.t >= water) return null;
    // 町の外の家と木は、大きく引き伸ばしてある。
    const far = found.item.scale > 2, { color, glow, kind } = surface(world, LIGHT, found, from, to, !(options.flat && far));
    if (glow === null) return { color: fog(color, found.t) };
    if (far) return { color: fog(glow, found.t * 0.8) };
    // 下地では、消えている灯りの色にする。
    return { color: fog(kind === 1 ? color.map((v) => v * 0.12) : color, found.t), glow };
  };
  rows.forEach((y, i) => {
    for (let x = 0; x < width; x++) {
      const color = [0, 0, 0], light = [0, 0, 0], samples = ss * ss;
      let seen = 0, lit = 0;
      const shine = (glow, share) => {
        lit += share;
        glow.forEach((v, k) => { light[k] += toScreen(v) * share; });
      };
      for (let q = 0; q < samples; q++) {
        const u = ((x + ((q % ss) + 0.5) / ss) / s + x0 - 195) / FOCAL, v = -((y + (Math.floor(q / ss) + 0.5) / ss) / s + y0 - HORIZON) / FOCAL, length = Math.hypot(u, v, 1);
        const to = [(FORWARD[0] + RIGHT[0] * u) / length, v / length, (FORWARD[2] + RIGHT[2] * u) / length], water = to[1] < 0 ? (WATER - CAMERA[1]) / to[1] : Infinity;
        const thing = see(CAMERA, to, water);
        if (thing !== null) {
          seen++;
          thing.color.forEach((v, k) => { color[k] += toScreen(v); });
          if (thing.glow !== undefined) shine(thing.glow, 1);
          continue;
        }
        if (water === Infinity) continue;
        // 水に映る灯り。水面の升ごとに波の傾きを変えて、縦に伸びた切れ切れの筋にする。
        const at = CAMERA.map((v, k) => v + to[k] * water), cx = Math.floor((at[0] * RIGHT[0] + at[2] * RIGHT[2]) / 7), cz = Math.floor((at[0] * FORWARD[0] + at[2] * FORWARD[2]) / 9);
        for (let r = 0; r < reflect; r++) {
          const across = (T.hash(cx, cz, r * 2) - 0.5) * 0.02, along = (T.hash(cx, cz, r * 2 + 1) - 0.35) * 0.16;
          const mirrored = see(at, bounce(to, [RIGHT[0] * across - FORWARD[0] * along, 1, RIGHT[2] * across - FORWARD[2] * along]), Infinity);
          if (mirrored?.glow !== undefined) shine(mirrored.glow, (2.4 / reflect) * Math.max(0, 1 - (y / s + y0 - 415) / 62));
        }
      }
      const at = (i * width + x) * 4, edge = Math.max(0, Math.min(1, Math.min(x / s, width / s - x / s) / fade));
      if (seen > 0) base.set([...color.map((v) => (v / seen) * 255), (seen / samples) * edge * edge * (3 - 2 * edge) * 255], at);
      if (lit > 0) lamps.set([...light.map((v) => (v / lit) * 255), Math.min(1, lit / samples) * 255], at);
    }
  });
  parentPort.postMessage({ rows, base, lamps });
}

// 向き normal の水面で跳ね返った光の向き。水の中には行かせない。
function bounce(to, normal) {
  const d = (2 * (to[0] * normal[0] + to[1] * normal[1] + to[2] * normal[2])) / (normal[0] ** 2 + 1 + normal[2] ** 2);
  return [to[0] - d * normal[0], Math.abs(to[1] - d), to[2] - d * normal[2]];
}
