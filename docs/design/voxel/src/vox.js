// 部品 1 つ分のボクセル。色は "素材:段"（段 0 = 暗い … 3 = 明るい）。
const BLOTCH = [0, 1, 1, 0, 0, 2, 1, 0, 1, 0, 0, 1];

export class Vox {
  constructor() { this.cells = new Map(); }
  set(x, y, z, c) { if (c) this.cells.set(`${x},${y},${z}`, c); return this; }
  get(x, y, z) { return this.cells.get(`${x},${y},${z}`); }
  del(x, y, z) { this.cells.delete(`${x},${y},${z}`); return this; }
  // 両端を含む箱。c は文字列か (x,y,z) => 文字列。
  box(x0, y0, z0, x1, y1, z1, c) {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++)
      this.set(x, y, z, typeof c === "function" ? c(x, y, z) : c);
    return this;
  }
  // 箱の表面だけ（上着など、体の外側に着せる殻）。
  shell(x0, y0, z0, x1, y1, z1, c) {
    return this.box(x0, y0, z0, x1, y1, z1, (x, y, z) =>
      x === x0 || x === x1 || z === z0 || z === z1 ? (typeof c === "function" ? c(x, y, z) : c) : null);
  }
  // 面に絵を貼る。rows は上の行から。"." は何もしない。"x" は削る。
  paint(face, ox, oy, depth, rows, key) {
    rows.forEach((row, r) => [...row].forEach((ch, i) => {
      if (ch === ".") return;
      const y = oy - r;
      const p = { front: [ox + i, y, depth], back: [ox - i, y, depth], left: [depth, y, ox - i], right: [depth, y, ox + i] }[face];
      if (ch === "x") this.del(...p); else this.set(...p, key[ch]);
    }));
    return this;
  }
}

// 布の塗り。下へ向かって 1 段ずつ暗くし、境目を塊でずらす。1 マスごとの乱数は使わない。
export function cloth(mat, y0, y1, { hi = 3, base = 2, lo = 1, seed = 0 } = {}) {
  const h = y1 - y0 + 1;
  return (x, y, z) => {
    const k = BLOTCH[(((x + 40) >> 1) * 5 + ((z + 40) >> 1) * 3 + seed) % BLOTCH.length];
    const up = y1 - y, down = y - y0;
    if (up === 0 || (k === 2 && up === 1)) return `${mat}:${hi}`;
    if (down < h * 0.22 + (k ? 1 : 0)) return `${mat}:${lo}`;
    return `${mat}:${base}`;
  };
}
