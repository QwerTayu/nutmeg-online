// 速報の掲示板の文字の面。木の板に墨で書く。client では、ここへ速報を流し込む。
import * as THREE from "three";
import { hash } from "./grid.js";

export function text(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
export const font = (w, s) => `${w} ${s}px "Hiragino Sans","Noto Sans JP",sans-serif`;
export function news(lines = ["港に荷が 3 つ届いた", "工房に新しい品が並んだ", "鐘楼が最後の段まで建った"]) {
  const map = text(620, 340, g => {
    for (let r = 0; r < 5; r++) {
      g.fillStyle = ["#d9b07a", "#cfa56e", "#dcb682", "#d3aa74", "#d8ae78"][r]; g.fillRect(0, r * 68, 620, 68);
      g.fillStyle = "#c2965f"; for (let i = 0; i < 9; i++) g.fillRect(Math.floor(hash(i, r, 1) * 50) * 10, r * 68 + 10 + Math.floor(hash(i, r, 2) * 4) * 10, 60 + Math.floor(hash(i, r, 3) * 14) * 10, 10);
      g.fillStyle = "#7a4f35"; g.fillRect(0, r * 68 + 62, 620, 6);
    }
    g.fillStyle = "#c25547"; g.fillRect(22, 14, 132, 50); g.fillStyle = "#f6f0e2"; g.font = font(700, 38); g.fillText("速報", 50, 53);
    g.fillStyle = "#2a1d1c"; g.font = font(700, 38);
    lines.forEach((s, i) => { g.fillText(s, 62, 122 + i * 68); g.fillStyle = "#7d3038"; g.fillRect(26, 98 + i * 68, 18, 18); g.fillStyle = "#2a1d1c"; });
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(62, 34), new THREE.MeshLambertMaterial({ map, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.12 }));
  m.position.set(0, 39, 2.1); m.receiveShadow = true; return m;
}
