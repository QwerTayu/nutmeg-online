import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

// 仮の町の地図（assets/maps/town.json）と、仮のタイルの絵（assets/tiles/placeholder.png）を作る。
// 地図は Tiled の JSON の形で書くので、Tiled で開いて直せる。Tiled で直したあとにこれを打つと、直したところは消える。

const TILE = 32;
const WIDTH = 40;
const HEIGHT = 30;

type Rgb = readonly [number, number, number];
type Tile = { readonly x: number; readonly y: number };
type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

// タイルの種類。並びが、タイルセットの中の番号（id）になる。歩けないタイルには walkable=false を付ける。
const KINDS = {
  grass: { color: [93, 143, 78], walkable: true },
  street: { color: [184, 165, 130], walkable: true },
  plaza: { color: [205, 191, 164], walkable: true },
  floor: { color: [154, 117, 82], walkable: true },
  wall: { color: [75, 80, 100], walkable: false },
  tree: { color: [46, 91, 51], walkable: false },
} as const satisfies Record<string, { color: Rgb; walkable: boolean }>;
type Kind = keyof typeof KINDS;
const KIND_NAMES = Object.keys(KINDS) as Kind[];

// 町の形（マス）。部屋は外周が壁で、入り口のマスだけ床にする。
const PLAZA: Rect = { x: 14, y: 7, width: 12, height: 10 };
const ROOM_A: Rect = { x: 3, y: 2, width: 9, height: 7 };
const ROOM_B: Rect = { x: 14, y: 19, width: 12, height: 7 };
const STREETS: readonly Rect[] = [
  { x: 1, y: 17, width: 38, height: 2 },
  { x: 7, y: 9, width: 2, height: 8 },
  { x: 12, y: 19, width: 2, height: 4 },
];
const DOORS: readonly Tile[] = [
  { x: 7, y: 8 },
  { x: 8, y: 8 },
  { x: 14, y: 21 },
  { x: 14, y: 22 },
];
const GROVES: readonly Rect[] = [
  { x: 30, y: 3, width: 3, height: 3 },
  { x: 33, y: 22, width: 3, height: 3 },
  { x: 3, y: 22, width: 3, height: 3 },
];
const SPAWN: Tile = { x: 19, y: 14 };

const REGIONS: readonly { name: string; kind: "plaza" | "room" | "street"; rect: Rect }[] = [
  { name: "広場", kind: "plaza", rect: PLAZA },
  { name: "部屋A", kind: "room", rect: ROOM_A },
  { name: "部屋B", kind: "room", rect: ROOM_B },
  ...STREETS.map((rect) => ({ name: "通り", kind: "street" as const, rect })),
];

function paintGround(): Kind[] {
  const ground: Kind[] = Array.from({ length: WIDTH * HEIGHT }, () => "grass");
  const put = ({ x, y }: Tile, kind: Kind) => {
    ground[y * WIDTH + x] = kind;
  };
  const fill = (rect: Rect, kind: Kind) => {
    for (let y = rect.y; y < rect.y + rect.height; y++) for (let x = rect.x; x < rect.x + rect.width; x++) put({ x, y }, kind);
  };
  fill(PLAZA, "plaza");
  for (const street of STREETS) fill(street, "street");
  for (const room of [ROOM_A, ROOM_B]) {
    fill(room, "wall");
    fill({ x: room.x + 1, y: room.y + 1, width: room.width - 2, height: room.height - 2 }, "floor");
  }
  for (const door of DOORS) put(door, "floor");
  for (const grove of GROVES) fill(grove, "tree");
  fill({ x: 0, y: 0, width: WIDTH, height: 1 }, "tree");
  fill({ x: 0, y: HEIGHT - 1, width: WIDTH, height: 1 }, "tree");
  fill({ x: 0, y: 0, width: 1, height: HEIGHT }, "tree");
  fill({ x: WIDTH - 1, y: 0, width: 1, height: HEIGHT }, "tree");
  return ground;
}

function shade([r, g, b]: Rgb, factor: number): Rgb {
  const channel = (value: number) => Math.min(255, Math.round(value * factor));
  return [channel(r), channel(g), channel(b)];
}

// タイルの絵。右と下の 1 px を少し暗くして、マスの境目を見せる。
function pixel(kind: Kind, px: number, py: number): Rgb {
  const base = KINDS[kind].color;
  const edge = px === TILE - 1 || py === TILE - 1;
  switch (kind) {
    case "grass":
      return shade(base, edge ? 0.9 : (px * 7 + py * 13) % 29 === 0 ? 0.8 : 1);
    case "street":
      return shade(base, edge ? 0.9 : (px * 5 + py * 11) % 23 === 0 ? 0.9 : 1);
    // 1 マスに石を 1 枚置く。石の継ぎ目がマスの境目になる。
    case "plaza":
      return shade(base, px >= TILE - 2 || py >= TILE - 2 ? 0.82 : px < 2 || py < 2 ? 1.06 : 1);
    case "floor":
      return shade(base, py % 8 === 7 ? 0.8 : edge ? 0.9 : 1);
    case "wall": {
      const mortar = py % 8 === 7 || (px + (Math.floor(py / 8) % 2) * 8) % 16 === 15;
      return shade(base, py < 6 ? 1.35 : mortar ? 0.8 : 1);
    }
    case "tree": {
      const d = Math.hypot(px - 15.5, py - 15.5);
      return d < 13 ? shade(base, d < 7 ? 1.2 : 1) : shade(KINDS.grass.color, 0.85);
    }
  }
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

// 8 bit の RGB の PNG。各行の頭に、フィルターなし（0）の 1 バイトを置く。
function png(width: number, height: number, colorAt: (x: number, y: number) => Rgb): Buffer {
  const stride = width * 3 + 1;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set(colorAt(x, y), y * stride + 1 + x * 3);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}

const px = (tiles: number) => tiles * TILE;

function townJson(ground: readonly Kind[]): string {
  const regions = REGIONS.map(({ name, kind, rect }, i) => ({
    height: px(rect.height),
    id: i + 1,
    name,
    properties: [{ name: "kind", type: "string", value: kind }],
    rotation: 0,
    type: "",
    visible: true,
    width: px(rect.width),
    x: px(rect.x),
    y: px(rect.y),
  }));
  const spawn = {
    height: 0,
    id: regions.length + 1,
    name: "spawn",
    point: true,
    rotation: 0,
    type: "",
    visible: true,
    width: 0,
    x: px(SPAWN.x) + TILE / 2,
    y: px(SPAWN.y) + TILE / 2,
  };
  const GROUND = "@ground@";
  const map = {
    compressionlevel: -1,
    height: HEIGHT,
    infinite: false,
    layers: [
      { data: GROUND, height: HEIGHT, id: 1, name: "ground", opacity: 1, type: "tilelayer", visible: true, width: WIDTH, x: 0, y: 0 },
      { draworder: "topdown", id: 2, name: "regions", objects: regions, opacity: 1, type: "objectgroup", visible: true, x: 0, y: 0 },
      { draworder: "topdown", id: 3, name: "points", objects: [spawn], opacity: 1, type: "objectgroup", visible: true, x: 0, y: 0 },
    ],
    nextlayerid: 4,
    nextobjectid: spawn.id + 1,
    orientation: "orthogonal",
    renderorder: "right-down",
    tiledversion: "1.11.2",
    tileheight: TILE,
    tilesets: [
      {
        columns: KIND_NAMES.length,
        firstgid: 1,
        image: "../tiles/placeholder.png",
        imageheight: TILE,
        imagewidth: px(KIND_NAMES.length),
        margin: 0,
        name: "placeholder",
        spacing: 0,
        tilecount: KIND_NAMES.length,
        tileheight: TILE,
        tiles: KIND_NAMES.map((kind, id) => ({
          id,
          properties: [{ name: "walkable", type: "bool", value: KINDS[kind].walkable }],
          type: kind,
        })),
        tilewidth: TILE,
      },
    ],
    tilewidth: TILE,
    type: "map",
    version: "1.10",
    width: WIDTH,
  };
  // タイルの並びは、地図の 1 行を 1 行に書く。差分で、どのマスを変えたかが見える。
  const rows = Array.from({ length: HEIGHT }, (_, y) =>
    ground
      .slice(y * WIDTH, (y + 1) * WIDTH)
      .map((kind) => KIND_NAMES.indexOf(kind) + 1)
      .join(","),
  );
  return `${JSON.stringify(map, null, 1).replace(`"${GROUND}"`, `[\n${rows.join(",\n")}]`)}\n`;
}

const root = new URL("../assets/", import.meta.url);
mkdirSync(new URL("maps/", root), { recursive: true });
mkdirSync(new URL("tiles/", root), { recursive: true });
writeFileSync(new URL("maps/town.json", root), townJson(paintGround()));
writeFileSync(
  new URL("tiles/placeholder.png", root),
  png(px(KIND_NAMES.length), TILE, (x, y) => pixel(KIND_NAMES[Math.floor(x / TILE)] ?? "grass", x % TILE, y)),
);
console.log("assets/maps/town.json と assets/tiles/placeholder.png を書いた");
