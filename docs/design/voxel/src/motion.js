// 動き。止まっている間も、息・視線・耳・尻尾・裾をそれぞれ別の周期で動かす。
const S = Math.sin, wave = (t, f, p = 0) => S(t * f * Math.PI * 2 + p);
const step = x => Math.max(0, x);
// たまに素早く動いて戻る（耳・まばたき・見回し）
const flick = (t, every, len, off = 0) => { const k = (t + off) % every; return k < len ? S((k / len) * Math.PI) : 0; };

export function pose({ root, nodes: n }, kind, t, seed = 0) {
  const T = t + seed * 1.7;
  const rot = (k, x = 0, y = 0, z = 0) => n[k].rotation.set(x, y, z);
  let hipY = 12, swing = 0;
  n.lids.visible = (T * 1.0) % 3.7 < 0.11;
  if (kind === "walk") {
    const p = T * 1.75 * Math.PI * 2, s = S(p), c = Math.cos(p);
    swing = s;
    hipY = 12 + Math.abs(c) * 0.9 - 0.5;
    rot("hips", 0.05, s * 0.1, c * 0.03); rot("torso", 0.07, -s * 0.2, 0); rot("head", -0.08, s * 0.11, -c * 0.03);
    rot("legL", -s * 0.72); rot("legR", s * 0.72);
    rot("shinL", step(c) * 0.85 + 0.08); rot("shinR", step(-c) * 0.85 + 0.08);
    rot("armL", s * 0.62, 0, 0.12); rot("armR", -s * 0.62, 0, -0.12);
    rot("foreL", -0.35 - step(-s) * 0.4); rot("foreR", -0.35 - step(s) * 0.4);
  } else {
    const b = wave(T, 0.32), look = flick(T, 7.3, 2.2) * 0.45 - flick(T, 9.1, 1.8, 4) * 0.35;
    hipY = 12;
    rot("hips", 0, 0.06, 0); rot("torso", 0.02 + b * 0.014, -0.06, 0); rot("head", 0.02 - b * 0.02, look, S(T * 0.7) * 0.03);
    rot("legL", -0.03, 0, 0.05); rot("legR", 0.06, 0, -0.05); rot("shinL", 0.03); rot("shinR", 0.03);
    rot("armL", 0.04 + b * 0.03, 0, 0.13 + b * 0.02); rot("armR", -0.02 + b * 0.03, 0, -0.13 - b * 0.02);
    rot("foreL", -0.16); rot("foreR", -0.2);
    if (kind === "wave") { rot("armR", -0.25, 0, -2.45 + wave(T, 0.9) * 0.08); rot("foreR", 0, 0, 0.25 + wave(T, 1.9) * 0.38); rot("head", -0.05, -0.12, 0.09); }
  }
  n.hips.position.y = hipY;
  const w = kind === "walk";
  rot("flapL", w ? 0.3 + step(-swing) * 0.3 : 0.05 + wave(T, 0.3) * 0.025, 0, 0.02);
  rot("flapR", w ? 0.3 + step(swing) * 0.3 : 0.05 + wave(T, 0.3, 0.6) * 0.025, 0, -0.02);
  rot("skirt", w ? -Math.abs(swing) * 0.22 : 0);
  rot("pack", w ? S(T * 1.75 * Math.PI * 4) * 0.03 : 0);
  rot("tail", wave(T, w ? 1.75 : 0.22, 1) * 0.08, wave(T, w ? 1.75 : 0.31) * 0.34, 0);
  const e = flick(T, 4.3, 0.22, 1) * 0.16;
  rot("earL", 0, 0, -e); rot("earR", 0, 0, flick(T, 6.1, 0.22) * 0.16);
  root.position.y = 0;
}
