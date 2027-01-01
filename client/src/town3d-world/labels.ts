import { type Workshop, colorHex } from "@nutmeg/shared";
import { BufferGeometry, Mesh, MeshLambertMaterial, PlaneGeometry, type Texture } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { workshopFraction } from "../plaza";
import { font, text } from "../voxel/news";
import { SITE_BOARD, WORKSHOP_NAME } from "./buildings";

// 建物に貼る文字の面。

// 幅 width に収まるまで、横に縮めて真ん中に書く。
const centered = (g: CanvasRenderingContext2D, s: string, y: number, width: number) => g.fillText(s, g.canvas.width / 2, y, width);

// 文字の面の材質。夜は、字が読めるように、絵の色のまま少し光らせる（world.ts の GLOW）。
const written = (map: Texture) => new MeshLambertMaterial({ name: "sign", map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0 });

// 工房の屋根の看板。ギルドの名前と、PJ のギルドなら建ち終わるまでの棒。
export function workshopLabel(shop: Workshop): Mesh<PlaneGeometry, MeshLambertMaterial> {
  const { width, height, at } = WORKSHOP_NAME;
  const fraction = workshopFraction(shop);
  const map = text(400, 112, g => {
    g.fillStyle = colorHex("wood-deep");
    g.fillRect(0, 0, 400, 112);
    g.fillStyle = colorHex("cream-light");
    g.font = font(700, 62);
    g.textAlign = "center";
    centered(g, shop.name, fraction === undefined ? 78 : 70, 372);
    if (fraction === undefined) return;
    g.fillStyle = colorHex("ink-deep");
    g.fillRect(60, 90, 280, 10);
    g.fillStyle = colorHex("jade");
    g.fillRect(60, 90, 280 * fraction, 10);
  });
  const mesh = new Mesh(new PlaneGeometry(width, height), written(map));
  if (import.meta.env.DEV) mesh.userData.workshop = { plot: shop.plot, name: shop.name, stage: shop.stage };
  mesh.position.set(...at);
  mesh.receiveShadow = true;
  return mesh;
}

// 建設予定地の札の、両面の文字。原点は、2 本の柱の真ん中の足元。
export function siteLabel(name: string): Mesh<BufferGeometry, MeshLambertMaterial> {
  const { width, height, y, depth } = SITE_BOARD;
  const map = text(496, 144, g => {
    g.fillStyle = colorHex("board-wood");
    g.fillRect(0, 0, 496, 144);
    g.fillStyle = colorHex("board-ink");
    g.textAlign = "center";
    g.font = font(700, 58);
    centered(g, name, 66, 464);
    g.fillStyle = colorHex("wood-deep");
    g.font = font(700, 40);
    centered(g, "建設予定地", 122, 464);
  });
  const front = new PlaneGeometry(width, height).translate(0, y, depth), back = new PlaneGeometry(width, height).rotateY(Math.PI).translate(0, y, -depth);
  const mesh = new Mesh<BufferGeometry, MeshLambertMaterial>(mergeGeometries([front, back]), written(map));
  mesh.receiveShadow = true;
  return mesh;
}
// 文字の面を片付ける。絵と材質と形は、面ごとに作っている。
export function dropLabel(mesh: Mesh<BufferGeometry, MeshLambertMaterial>): void {
  mesh.material.map?.dispose();
  mesh.material.dispose();
  mesh.geometry.dispose();
}
