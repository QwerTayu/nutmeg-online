// 絵にする町。client の配置（places.ts・land.ts）のとおりに並べる。工房と鐘楼は、育ったところを見せる。
import { T, World, toLinear } from "./trace.mjs";

const TILE = T.SIZE / T.OUTDOOR.width;
// 工房 1〜9 の段と、ギルドの色。
const LEVELS = [3, 1, 2, 3, 1, 2, 2, 3, 1];
const GUILD_COLORS = ["#2f8f83", "#c65e45", "#5479be", "#8d7bd4", "#d972a6", "#e89c4a", "#5cb88a", "#4d94b8", "#c25547"];

const made = new Map();
function grid(name, ...options) {
  const key = JSON.stringify([name, ...options]);
  if (!made.has(key)) made.set(key, T.GRIDS[name](...options));
  return made.get(key);
}

// part は、手前の港（near）か、奥の丘と家（far）。trees は、丘の木のうち、描く割合。
export function town(part, trees) {
  const world = new World(), hills = new Map();
  if (part === "near") {
    for (const { recipe, at } of T.scattered()) {
      // 花は、小さすぎてちらつく。
      if (recipe[0] !== "flowers") for (const place of at) world.add(grid(...recipe), place);
    }
    for (const [kind, place] of T.BOATS) world.add(grid("boat", kind), place);
    for (const lot of T.OUTDOOR.lots) {
      const building = T.BUILDINGS[lot.name], plot = T.plotOf(lot), [x, z] = T.centerOf(lot);
      if (building !== undefined) world.add(grid(...building), [x, 0, z]);
      else if (plot !== null) {
        const level = LEVELS[plot - 1], style = { kind: level === 1 ? "shed" : "shop", level, mat: ["ochre", "mist", "rose", "sage"][((plot - 1) >> 1) % 4], seed: plot + 1 };
        const shape = T.workshop(style);
        world.add(T.isWestWorkshop(lot) ? T.mirrored(shape) : shape, [x, 0, z], { [T.GUILD_PAINT]: T.guildRamp(GUILD_COLORS[plot - 1]) });
      }
    }
    world.add(grid("board"), [T.BOARD[0], 0, T.BOARD[1]]).add(grid("belfry", 5), [T.TOWER[0], 0, T.TOWER[1]]);
  } else {
    const far = T.outskirts();
    far.homes.forEach((place, i) => world.add(grid("farHouse", ["rose", "ochre", "mist", "lime"][i % 4], i % 4), place));
    far.trees.filter((_, i) => T.hash(i, 7) < trees).forEach((place, i) => world.add(grid("farTree", i % 2), place));
    // 丘は、46 ボクセル角の柱の、上の面だけを使う。
    for (const { position, normal, color } of far.blocks) for (let i = 0; i < position.length / 12; i++) {
      if (normal[i * 16 + 1] <= 0) continue;
      hills.set(`${Math.round(position[i * 12] / HILL)},${Math.round(position[i * 12 + 2] / HILL)}`, { height: position[i * 12 + 1], color: [0, 1, 2].map((k) => color[i * 12 + k] / 2) });
    }
  }
  world.build();

  // 遠くから見る地面は、SOFT ボクセルの升ごとにならす（町の画面の mipmap と同じ働き）。
  const map = T.carpet(), side = Math.ceil(T.SIZE / SOFT), sums = new Float32Array(side * side * 4);
  const cellAt = (x, z) => (Math.floor(z / SOFT) * side + Math.floor(x / SOFT)) * 4;
  for (let z = 0; z < T.SIZE; z++) for (let x = 0; x < T.SIZE; x++) {
    const from = (z * T.SIZE + x) * 4, to = cellAt(x, z);
    for (let k = 0; k < 3; k++) sums[to + k] += toLinear(map[from + k] / 255);
    sums[to + 3]++;
  }
  const isLand = (x, z) => {
    if (x < 0 || z < 0 || x >= T.SIZE || z >= T.SIZE || (part === "far" && z > 12 * TILE)) return false;
    const kind = T.kindAt(Math.floor(x / TILE), Math.floor(z / TILE));
    return kind !== null && kind !== "sea";
  };
  return Object.assign(world, { hills, isLand, ground: (x, z) => [0, 1, 2].map((k) => sums[cellAt(x, z) + k] / sums[cellAt(x, z) + 3]) });
}
const HILL = 46, SOFT = 6;

// 地面と丘に当たるところ。
export function land(world, from, to, limit) {
  let ground = null;
  if (to[1] < 0) {
    const t = -from[1] / to[1], x = from[0] + to[0] * t, z = from[2] + to[2] * t;
    if (t < limit && world.isLand(x, z)) ground = { t, normal: [0, 1, 0], albedo: world.ground(x, z) };
  }
  // 丘は、柱の格子をたどる。
  const step = [0, 2].map((k) => (to[k] > 0 ? 1 : -1)), cell = [0, 2].map((k) => Math.floor(from[k] / HILL)), delta = [0, 2].map((k) => Math.abs(HILL / to[k]));
  const next = [0, 2].map((k, i) => ((cell[i] + (step[i] > 0 ? 1 : 0)) * HILL - from[k]) / to[k]), end = Math.min(limit, ground?.t ?? Infinity, 9000);
  for (let t = 0, side = 0; t < end;) {
    const out = Math.min(...next), hill = world.hills.get(cell.join(","));
    if (hill !== undefined) {
      const inAt = from[1] + to[1] * t, outAt = from[1] + to[1] * out;
      if (inAt <= hill.height && inAt > -9) return { t, normal: side === 0 ? [-step[0], 0, 0] : [0, 0, -step[1]], albedo: hill.color };
      if (inAt > hill.height && outAt <= hill.height) return { t: (hill.height - from[1]) / to[1], normal: [0, 1, 0], albedo: hill.color };
    }
    t = out;
    side = next[0] < next[1] ? 0 : 1;
    cell[side] += step[side];
    next[side] += delta[side];
  }
  return ground;
}
