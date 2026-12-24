// 町の外に足す物。建つ途中の建物、建設予定地、休業中の札、喫煙所、祭りの帆幕、ペット。
import * as THREE from "three";
import { Grid, solidify, hash } from "./grid.js";
import { q, mod, iron, lime, ring } from "./kit.js";
import { brick } from "./pieces.js";
import { text, font } from "./news.js";

const add = (to, o, x = 0, y = 0, z = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; to.add(o); return o; };
export function label(lines, w, h, { bg = "#cfa56e", ink = "#2a1d1c", size = 60 } = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: text(w * 12, h * 12, c => { c.fillStyle = bg; c.fillRect(0, 0, w * 12, h * 12); c.fillStyle = ink; c.textAlign = "center"; c.textBaseline = "middle"; c.font = font(700, size); lines.forEach((s, i) => c.fillText(s, w * 6, h * 12 * ((i + 0.5) / lines.length))); }) })); return m;
}
// 区画の杭と縄、立て札。w と d はマスの数
export function plot(w, d, lines) {
  const out = new THREE.Group(), a = Math.round(w * 11.5) - 4, b = Math.round(d * 11.5) - 4, g = new Grid(-a - 3, 0, -b - 3, a + 3, 46, b + 3);
  const post = (x, z) => g.box(x - 1, 0, z - 1, x + 1, 16, z + 1, (_, y) => (y > 12 ? "red:2" : y > 9 ? "cream:3" : "timber:1.5"));
  const line = (x0, z0, x1, z1) => { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 24)); for (let i = 0; i < n; i++) { const p = t => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t], len = 24; post(...p(i / n).map(Math.round)); for (let k = 0; k <= len; k++) { const [x, z] = p((i + k / len) / n).map(Math.round); g.set(x, 12 - Math.round(Math.sin((k / len) * Math.PI) * 4), z, k & 2 ? "rope:2.25" : "rope:1.25"); } } };
  // 手前の真ん中は、歩いて入れるように開けておく
  line(-a, -b, a, -b); line(a, -b, a, b); line(-a, b, -a, -b); line(-a, b, -16, b); line(16, b, a, b); post(a, b); post(-16, b);
  const sx = -a + 20; g.box(sx - 1, 0, -b + 8, sx + 1, 22, -b + 10, "timber:1.25").box(sx - 17, 22, -b + 8, sx + 17, 41, -b + 10, (x, y) => (Math.abs(x - sx) > 15 || y < 24 || y > 39 ? "timber:2.25" : "timber:1.5"));
  out.add(solidify(g)); const l = label(lines, 29, 14, { size: 46 }); l.position.set(sx, 31.5, -b + 11.2); out.add(l); return out;
}
// 建つ途中。できあがりの建物（buildings.js の Grid）を下から t（0〜1）まで残し、足場を組む
export function rising(full, t) {
  const [x0, y0, z0] = full.min, [w, h, d] = full.size, cells = [];
  let a = [1e9, 0, 1e9], b = [-1e9, 0, -1e9];
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) if (full.data[(y * d + z) * w + x]) { if (y > 8 && y < 30) { a = [Math.min(a[0], x + x0), 0, Math.min(a[2], z + z0)]; b = [Math.max(b[0], x + x0), 0, Math.max(b[2], z + z0)]; } b[1] = Math.max(b[1], y); }
  const top = Math.round(b[1] * t), pad = 12, g = new Grid(Math.min(x0, a[0] - pad), 0, Math.min(z0, a[2] - pad), Math.max(x0 + w - 1, b[0] + pad), Math.max(h, top + 34), Math.max(z0 + d - 1, b[2] + pad));
  for (let y = 0; y < Math.min(h, top + 14); y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const c = full.data[(y * d + z) * w + x]; if (c && y + y0 <= top + Math.floor(hash((x + 60) >> 4, (z + 60) >> 4, 3) * 3 - 1) * 7) g.set(x + x0, y + y0, z + z0, full.names[c]); }
  if (t >= 1) return g;
  // 足場。丸太の柱を 1 マスごとに立て、板を 28 ごとに渡す
  const X0 = a[0] - 9, X1 = b[0] + 9, Z0 = a[2] - 9, Z1 = b[2] + 9, H = top + 24, pole = (x, z) => g.box(x, 0, z, x + 1, H + Math.floor(hash(x, z) * 8), z + 1, (_, y) => (mod(y, 28) < 3 ? "rope:1.5" : "timber:2"));
  const n = Math.max(2, Math.round((X1 - X0) / 30)), m = Math.max(2, Math.round((Z1 - Z0) / 30));
  for (let i = 0; i <= n; i++) for (const z of [Z0, Z1]) pole(Math.round(X0 + ((X1 - X0) * i) / n), z); for (let i = 1; i < m; i++) for (const x of [X0, X1]) pole(x, Math.round(Z0 + ((Z1 - Z0) * i) / m));
  for (let y = 28; y < H; y += 28) { const bd = (x, _, z) => (mod(x + z, 31) === 0 ? "timber:0.75" : `deck:${1.5 + hash((x + z) >> 4, y) * 1.4}`); for (const z of [Z0 + 1, Z1 - 6]) g.box(X0, y, z, X1 + 1, y, z + 6, bd); for (const x of [X0 + 1, X1 - 6]) g.box(x, y, Z0, x + 6, y, Z1, bd); g.box(X0, y + 11, Z1 + 1, X1, y + 11, Z1 + 1, "timber:1.5"); }
  // 梯子と滑車
  const lx = X0 + 14; for (const x of [lx, lx + 8]) for (let y = 0; y < Math.min(H, 40); y++) g.set(x, y, Z1 + 9 - Math.floor(y / 6), "timber:2.5"); for (let y = 4; y < Math.min(H, 40); y += 5) g.box(lx, y, Z1 + 9 - Math.floor(y / 6), lx + 8, y, Z1 + 9 - Math.floor(y / 6), "timber:1.5");
  const px = X1 - 10; g.box(px, H - 4, Z1 - 8, px + 1, H - 2, Z1 + 11, "timber:1.5"); for (let y = 24; y < H - 4; y++) g.set(px, y, Z1 + 10, "rope:1.5"); g.box(px - 5, 15, Z1 + 6, px + 5, 23, Z1 + 12, (x, y, z) => brick("lime", x + 40, y, { w: 6, h: 5, seed: z >> 3 }) ?? "lime:1");
  return g;
}
export function materials() { // 積んだ石と材木
  const g = new Grid(-24, 0, -14, 24, 24, 14);
  for (const [x, y, z] of [[-22, 0, -8], [-10, 0, -8], [-22, 0, 2], [-10, 0, 2], [-16, 7, -4], [-20, 14, -4]]) g.box(x, y, z, x + 10, y + 6, z + 8, (a, b, c) => (a === x || b === y ? "lime:1.25" : `lime:${q(2 + hash(x, z, y) * 0.6)}`));
  for (let i = 0; i < 7; i++) { const y = i < 4 ? 0 : 4, z = -9 + (i < 4 ? i * 5 : (i - 4) * 5 + 2); g.box(4, y, z, 23, y + 3, z + 3, (x) => (x === 23 ? "timber:3" : `timber:${1.5 + (i % 3) * 0.3}`)); } return g;
}
// 休業中の札。工房の扉に掛ける
export function closed() {
  const out = new THREE.Group(), g = new Grid(-12, 0, 0, 12, 20, 3);
  g.box(-11, 0, 0, 10, 11, 1, (x, y) => (x === -11 || x === 10 || y === 0 || y === 11 ? "timber:2.25" : "timber:1.25")); for (let i = 0; i < 8; i++) for (const s of [-1, 1]) g.set(s * (8 - i), 12 + i, 0, "rope:2"); out.add(solidify(g)); const l = label(["休業中"], 19, 9, { size: 62 }); l.position.set(0, 6, 2.2); out.add(l); return out;
}
// 煙。spots（[x, y, z] の並び）から昇り、いる人の数（crowd）で濃くなる。人がいなければ出ない
export function smoke(spots) {
  const N = 240, puff = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: "#e8e4e0", transparent: true, opacity: 0.22, depthWrite: false }), N), m = new THREE.Matrix4(); puff.frustumCulled = false; puff.crowd = 0;
  puff.tick = t => { const on = Math.min(N, puff.crowd * 60); puff.count = on; for (let i = 0; i < on; i++) { const a = (t * (0.05 + hash(i, 2) * 0.03) + hash(i)) % 1, s = (1.5 + a * 6) * Math.min(1, (1 - a) * 4, a * 8), [x, y, z] = spots[i % spots.length]; puff.setMatrixAt(i, m.makeScale(s, s * 0.8, s).setPosition(x + Math.sin(a * 5 + i) * (6 + a * 18) + a * 14, y + a * 58, z + Math.cos(a * 4 + i * 2) * (5 + a * 14))); } puff.instanceMatrix.needsUpdate = true; };
  return puff;
}
// 屋外の喫煙所。石の囲いと灰の壺だけにし、腰掛けは置かない（WORLD_CONCEPT.md）
export function smoking() {
  const out = new THREE.Group(), R = 50, g = new Grid(-R - 8, 0, -R - 8, R + 8, 66, R + 8);
  for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) { const d = Math.hypot(x, z); if (d < R - 2) { const n = Math.floor(d / 9), a = Math.floor(((Math.atan2(z, x) + Math.PI) * d) / 14); g.set(x, 0, z, mod(Math.floor(d), 9) === 0 ? "stone:0.75" : `stone:${q(1.75 + (hash(n, a, 4) - 0.5) * 0.8)}`); } }
  ring(g, 0, 0, R, 0, 20, (u, y) => null, 7);
  for (let x = -R - 4; x <= R + 4; x++) for (let z = -R - 4; z <= R + 4; z++) { const d = Math.hypot(x, z), a = Math.atan2(z, x); if (d < R - 4 || d > R + 3 || (a > 0.75 && a < 2.4)) continue; const u = Math.round((a + 4) * R); g.box(x, 0, z, x, 20, z, (_, y) => lime(u, y, 5, 1.6)); g.box(x, 21, z, x, 22, z, `lime:${2.5}`); if (hash(u >> 2, 3) > 0.62) g.box(x, 23, z, x, 23 + Math.floor(hash(u >> 1, x) * 3), z, "grass:1.75"); }
  const urn = (cx, cz) => { for (let y = 1; y < 20; y++) { const r = y < 3 ? 5 : y < 6 ? 3 : y < 16 ? 3 + (y - 6) * 0.35 : 7; for (let x = -7; x < 7; x++) for (let z = -7; z < 7; z++) if (Math.hypot(x + 0.5, z + 0.5) < r) g.set(cx + x, y, cz + z, y > 17 && Math.hypot(x + 0.5, z + 0.5) < 5.5 ? "rope:2.25" : y === 19 ? "bronze:2.5" : y === 15 ? "gold:1.75" : `bronze:${x < 0 ? 1.5 : 1}`); } };
  urn(0, -12); urn(-24, 8); urn(24, 8);
  // 煙管の看板
  g.box(-1, 1, -R + 9, 1, 46, -R + 11, "timber:1.25").box(-15, 40, -R + 9, 15, 62, -R + 11, (x, y) => (Math.abs(x) > 13 || y < 42 || y > 60 ? "timber:2.25" : "timber:1")); g.box(-9, 48, -R + 12, 5, 49, -R + 12, "gold:2").box(5, 48, -R + 12, 9, 53, -R + 12, "hide:2").box(6, 54, -R + 12, 8, 54, -R + 12, "glow:1"); for (const [x, y] of [[6, 56], [7, 57], [7, 58], [6, 59]]) g.set(x, y, -R + 12, "cream:2.5");
  out.add(solidify(g)); const puff = smoke([[0, 24, -12], [-24, 24, 8], [24, 24, 8]]); out.add(puff); out.crowd = 0;
  out.tick = t => { puff.crowd = out.crowd; puff.tick(t); };
  return out;
}
// 祭りのサイトを見られる場所。2 本の帆柱に張った帆幕に、画面の写しを出す。画面の中身は見本
export function screen() {
  const out = new THREE.Group(), g = new Grid(-62, 0, -16, 62, 122, 22);
  g.box(-58, 0, -12, 57, 5, 12, (x, y, z) => (y === 5 ? `lime:${mod(x, 14) === 0 || mod(z, 12) === 0 ? 1.25 : 2.25}` : lime(x + 80, y, 3, 1.75))).box(-50, 0, 13, 49, 2, 18, (_, y) => `lime:${y === 2 ? 2.5 : 1.5}`);
  for (const s of [-54, 51]) { g.box(s, 6, -3, s + 3, 112, 0, (_, y) => (mod(y, 25) < 3 ? "rope:1.75" : "timber:1.75")).box(s - 2, 6, -5, s + 5, 12, 2, "slate:1.5").box(s, 113, -3, s + 3, 116, 0, "gold:2.25"); for (let i = 0; i < 14; i++) for (let y = 0; y < 8 - (i >> 2); y++) g.set(s + (s < 0 ? 4 : -1) + (s < 0 ? i : -i), 112 - y, -2, y & 2 ? "cream:3" : "red:2"); }
  g.box(-54, 104, -4, 54, 106, -1, "timber:1.25").box(-50, 30, -4, 50, 32, -1, "timber:1.25"); for (let x = -46; x < 47; x += 8) g.box(x, 101, -2, x, 107, 0, "rope:2"); for (const x of [-46, 46]) g.box(x, 24, -2, x, 30, -2, "rope:1.5");
  g.box(-47, 33, -2, 46, 101, -2, "cream:2.5"); for (const x of [-40, 34]) g.box(x, 6, 4, x + 5, 14, 9, (_, y) => (y > 12 ? "gold:1.5" : y > 8 ? "glow:1.5" : iron)); out.add(solidify(g));
  const map = text(1120, 780, c => { c.fillStyle = "#f6f0e2"; c.fillRect(0, 0, 1120, 780); c.fillStyle = "#4d94b8"; c.fillRect(0, 0, 1120, 330); c.fillStyle = "#f2c14e"; c.fillRect(820, 70, 130, 130); c.fillStyle = "#c25547"; for (let i = 0; i < 14; i++) { c.fillRect(i * 80, 300, 40, 40); } c.fillStyle = "#f6f0e2"; c.font = font(700, 96); c.fillText("港まつり", 70, 190); c.font = font(700, 40); c.fillText("見本のページ", 74, 258);
    ["#6fa34e", "#d9965b", "#8d7bd4"].forEach((f, i) => { c.fillStyle = f; c.fillRect(70 + i * 340, 400, 300, 170); c.fillStyle = "#1e1c2a"; c.font = font(700, 38); c.fillText(["催し", "屋台", "行き方"][i], 70 + i * 340, 630); c.fillStyle = "#946b48"; c.fillRect(70 + i * 340, 660, 260, 12); c.fillRect(70 + i * 340, 690, 200, 12); }); });
  const s = new THREE.Mesh(new THREE.PlaneGeometry(92, 66), new THREE.MeshLambertMaterial({ map, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.15 })); s.position.set(0, 67, -0.4); s.userData.time = l => { s.material.emissiveIntensity = 0.12 + l.lamp * 0.6; }; out.add(s); return out;
}
// ペット。住人のひざの高さまで。脚・頭・尻尾を分けて動かす
export function pet(kind = "cat", coat = ["ginger", "cream"]) {
  const root = new THREE.Group(), [a, b] = coat, cat = kind === "cat", part = (w, f, x, y, z) => { const g = new Grid(-12, -12, -12, 12, 14, 12); f(g); const o = solidify(g); o.scale.setScalar(1); const n = new THREE.Group(); n.add(o); n.position.set(x, y, z); w.add(n); return n; };
  const fur = (x, y, z) => `${a}:${q((cat && mod(z, 4) === 0 && y > 1 ? 1 : 2) + (hash(x >> 1, y >> 1, z >> 1) > 0.8 ? 0.25 : 0))}`, L = cat ? 6 : 7, H = cat ? 6 : 8;
  const body = part(root, g => g.box(-3, 0, -L, 2, 5, L - 1, (x, y, z) => ((Math.abs(x + 0.5) > 2 && (y === 0 || y === 5)) ? null : y < 2 ? `${b}:2.5` : fur(x, y, z))).box(-3, 4, L - 3, 2, 5, L - 2, "red:2").set(0, 3, L, "gold:2.5"), 0, H, 0);
  const legs = [[-2, -L + 2], [2, -L + 2], [-2, L - 2], [2, L - 2]].map(([x, z]) => part(root, g => g.box(-1, -H, -1, 0, 0, 0, (_, y) => (y < -H + 2 ? `${b}:2.75` : `${a}:1.75`)), x, H, z));
  const head = part(root, g => {
    g.box(-4, -2, -2, 3, 4, 4, (x, y, z) => (Math.abs(x + 0.5) > 3 && (y === -2 || y === 4) ? null : y < 0 && z > 1 ? `${b}:2.75` : fur(x, y, z + 1)));
    if (cat) { for (const x of [-4, 2]) g.box(x, 5, -1, x + 1, 6, 0, `${a}:1.75`).set(x === -4 ? -4 : 3, 7, -1, `${a}:1.5`); g.box(-1, -1, 5, 0, 0, 5, `${b}:3`).set(-1, 0, 6, "rose:1.5").set(0, 0, 6, "rose:1.5"); }
    else { for (const x of [-5, 4]) g.box(x, -2, -1, x, 4, 2, `${a}:1`); g.box(-2, -2, 5, 1, 0, 8, `${b}:2.5`).box(-1, 0, 9, 0, 0, 9, "dark:0").box(-1, -3, 6, 0, -3, 8, "red:3"); }
    for (const x of [-3, 2]) g.box(x, 1, 5, x, 2, 5, a === "dark" ? "gold:2.5" : "dark:0");
  }, 0, H + (cat ? 6 : 7), L);
  const tail = part(root, g => { if (cat) for (let i = 0; i < 10; i++) g.box(-1, i > 4 ? i - 3 : 0, -Math.min(i, 5), 0, i > 4 ? i - 2 : 1, -Math.min(i, 5), i > 7 ? `${b}:2.75` : `${a}:${i & 2 ? 1.25 : 2}`); else for (let i = 0; i < 6; i++) g.box(-1, i, -i, 0, i + 1, -i + 1, i > 3 ? `${b}:2.75` : `${a}:1.75`); }, 0, H + 4, -L);
  root.tick = (t, walk = false) => { const s = Math.sin(t * 9); legs.forEach((l, i) => { l.rotation.x = walk ? (i === 0 || i === 3 ? s : -s) * 0.6 : 0; }); tail.rotation.y = Math.sin(t * (cat ? 1.6 : 11)) * (cat ? 0.3 : 0.5); head.rotation.y = walk ? 0 : Math.sin(t * 0.7) * 0.35; head.rotation.z = Math.max(0, Math.sin(t * 0.43) - 0.85) * 2; body.position.y = H + (walk ? Math.abs(s) * 0.5 : Math.sin(t * 2) * 0.12); };
  root.traverse(o => { o.frustumCulled = false; }); return root;
}
// 評議会の石碑。称号と記録を刻む面を 3 枚並べる。文字は見本
export function stele() {
  const out = new THREE.Group(), g = new Grid(-62, 0, -22, 62, 96, 26);
  for (let i = 0; i < 3; i++) g.box(-58 + i * 4, i * 4, -18 + i * 3, 57 - i * 4, i * 4 + 3, 20 - i * 4, (x, y, z) => (y === i * 4 + 3 ? (mod(x, 19) === 0 ? "lime:1.5" : "lime:2.6") : lime(x + 80, y, i, 1.75)));
  for (const [cx, w, h] of [[-32, 12, 58], [0, 15, 78], [32, 12, 58]]) {
    for (let x = -w; x < w; x++) { const r = Math.abs(x + 0.5) / w, top = 12 + h - Math.round(r ** 1.6 * w * 0.9); g.box(cx + x, 12, -7, cx + x, top, 1, (a, y, z) => (y === top ? "slate:2.75" : `slate:${q(1.6 + (hash((a + z) >> 2, y >> 3, w) - 0.5) * 0.4)}`)); const e = w - Math.abs(x + 0.5); if (e > 1.5 && e < 3) g.box(cx + x, 17, 2, cx + x, top - 4, 2, "gold:1.5"); }
    g.box(cx - w + 2, 16, 2, cx + w - 3, 16, 2, "gold:1.5").box(cx - w - 1, 12, -9, cx + w, 14, 3, (_, y) => `lime:${y === 14 ? 2.75 : 1.5}`);
  }
  // 真ん中の頂に羅針の星。墓に見えないよう、花は供えない
  for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) if (Math.abs(a) * Math.abs(b) < 3 && Math.abs(a) + Math.abs(b) < 7) g.set(a, 76 + b, 2, Math.abs(a) + Math.abs(b) < 2 ? "red:2" : "gold:2.25");
  out.add(solidify(g));
  for (const [x, w, h, y, lines] of [[-32, 17, 32, 38, ["称号", "一番星", "鐘の守"]], [0, 23, 44, 44, ["記録", "octocat", "hubot", "monalisa"]], [32, 17, 32, 38, ["航路", "一の便", "二の便"]]]) { const l = label(lines, w, h, { bg: "#3a4658", ink: "#f2c14e", size: 48 }); l.position.set(x, y, 2.2); out.add(l); }
  return out;
}
