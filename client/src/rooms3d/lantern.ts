import { MATERIAL_RAMPS } from "@nutmeg/shared";

// 部屋の組み立てを待つ間に出すランタン。火のない絵の上に、火のある絵を重ね、濃さだけを CSS（indoors.css）で変える。
// 組み立てで画面の側が忙しくても止まらないように、コマごとに描き直さない。

// 立方体の集まり。x0・y0・z0 から x1・y1・z1 までを、素材の色の何段目（0〜3）で塗るか。
type Box = readonly [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, name: keyof typeof MATERIAL_RAMPS, level: number];
const FRAME: readonly Box[] = [
  [-3, 0, -3, 3, 0, 3, "slate", 1], [-2, 1, -2, 2, 1, 2, "slate", 2], [-1, 2, -1, 1, 2, 1, "lime", 1],
  ...([[-2, -2], [-2, 2], [2, -2], [2, 2]] as const).map(([x, z]): Box => [x, 2, z, x, 7, z, "slate", 2]),
  [-3, 8, -3, 3, 8, 3, "slate", 2], [-2, 9, -2, 2, 9, 2, "slate", 1], [-1, 10, -1, 1, 10, 1, "slate", 2], [0, 11, 0, 0, 12, 0, "gold", 1],
];
const FLAME: readonly Box[] = [[-1, 3, -1, 1, 5, 1, "glow", 1], [0, 6, 0, 0, 6, 0, "glow", 2]];

// 斜め上から見た絵。立方体の見える 3 面（上・左・右）を、奥から順に塗る。
function drawing(boxes: readonly Box[]): string {
  const cells = new Map<string, readonly [number, number, number, Box]>();
  for (const box of boxes) for (let x = box[0]; x <= box[3]; x++) for (let y = box[1]; y <= box[4]; y++) for (let z = box[2]; z <= box[5]; z++) cells.set(`${x},${y},${z}`, [x, y, z, box]);
  const faces = [...cells.values()].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]).flatMap(([x, y, z, [, , , , , , name, level]]) => {
    const px = (x - z) * 7, py = (x + z) * 4 - y * 8, lit = name === "glow" ? 0 : 1;
    const face = (next: string, step: number, points: string) => {
      const fill = MATERIAL_RAMPS[name][Math.max(0, Math.min(3, level + step))];
      return cells.has(next) ? [] : [`<path transform="translate(${px} ${py})" d="M${points}z" fill="${fill}" stroke="${fill}" stroke-width=".5"/>`];
    };
    return [
      ...face(`${x},${y + 1},${z}`, lit, "0-8 7-4 0 0-7-4"),
      ...face(`${x},${y},${z + 1}`, 0, "-7-4 0 0 0 8-7 4"),
      ...face(`${x + 1},${y},${z}`, -lit, "7-4 0 0 0 8 7 4"),
    ];
  });
  return `<svg viewBox="-56 -124 112 160" aria-hidden="true">${faces.join("")}</svg>`;
}

export const lantern = (): string =>
  `<div class="room-lantern" role="status"><div class="room-lantern-art"><i></i>${drawing(FRAME)}${drawing([...FRAME, ...FLAME])}</div>明かりをつけています</div>`;
