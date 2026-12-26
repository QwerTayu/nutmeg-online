// 船のまわりの水の絵（wake.png）。水に映る船（切れ切れの塊）と、船体のきわの泡。draw.mjs から呼ぶ。
import { FORWARD, RIGHT, TO, WATERLINE, from, light, ship } from "./at-sea.mjs";
import { T, savePng, surface, toScreen } from "./trace.mjs";

// 1 ボクセルを 1.5 px で描く。船の絵（縦 196 ボクセル）の、上から TOP px のところから描く。
const PX = 1.5, WIDTH = 190 * PX + 40, HEIGHT = 230, TOP = 110, RAYS = 9;
// 泡・灯りの映り・帆の映り・船体の映り。最後の値は濃さ。
const FOAM = [176, 193, 226, 0.7], LAMP = [242, 178, 92, 0.72], SAIL = [112, 128, 176, 0.34], HULL = [10, 14, 34, 0.42];

const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
  const start = from((x + 0.5 - WIDTH / 2) / PX, -(y + TOP + 0.5 - (196 * PX) / 2) / PX), t = (WATERLINE - start[1]) / TO[1], at = start.map((v, k) => v + TO[k] * t);
  if (ship.hit(start, TO, t) !== null) continue;
  // 水面の升ごとに、波の傾きを決める。
  const cz = Math.floor((at[0] * FORWARD[0] + at[2] * FORWARD[2]) / 6), cx = Math.floor((at[0] * RIGHT[0] + at[2] * RIGHT[2] + T.hash(cz, 3) * 9) / 9);
  const beside = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4).some((a) => ship.hit([at[0] + Math.cos(a) * 5, WATERLINE + 40, at[2] + Math.sin(a) * 5], [0.0001, -1, 0.0001], 40, true) !== null);
  // 船から離れるほど、映る塊を減らす。
  if (!beside && T.hash(cz, 17) * 0.55 + T.hash(cx, cz, 23) * 0.45 < (y - 128) / 100) continue;
  let warm = 0, pale = 0, dark = 0;
  for (let r = 0; r < RAYS; r++) {
    const across = (T.hash(cx, cz, r * 2) - 0.5) * 0.05, along = (T.hash(cx, cz, r * 2 + 1) - 0.42) * 0.2;
    const normal = [RIGHT[0] * across - FORWARD[0] * along, 1, RIGHT[2] * across - FORWARD[2] * along];
    const d = (2 * (TO[0] * normal[0] + TO[1] + TO[2] * normal[2])) / (normal[0] ** 2 + 1 + normal[2] ** 2), up = [TO[0] - d * normal[0], Math.abs(TO[1] - d), TO[2] - d * normal[2]];
    const found = ship.hit(at, up);
    if (found === null) continue;
    const { color, glow } = surface(ship, light, found, at, up, false);
    if (glow !== null) warm++;
    else if (color.reduce((sum, v) => sum + toScreen(v), 0) > 1) pale++;
    else dark++;
  }
  const paint = beside && T.hash(cx, cz, 91) > 0.42 ? FOAM : warm >= 2 ? LAMP : pale + dark < 4 ? null : pale > dark ? SAIL : HULL;
  if (paint !== null) pixels.set([...paint.slice(0, 3), paint[3] * 255], (y * WIDTH + x) * 4);
}
savePng("wake.png", WIDTH, HEIGHT, pixels);
