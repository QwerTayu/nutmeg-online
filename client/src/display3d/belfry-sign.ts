import { type Facility, type TileRect, colorHex, roleHex } from "@nutmeg/shared";
import { BoxGeometry, type Camera, CanvasTexture, MathUtils, Mesh, MeshBasicMaterial, type PerspectiveCamera, type Scene, SRGBColorSpace, Sprite, SpriteMaterial } from "three";
import { facilityDone, facilityFraction, facilityLabel } from "../plaza";
import { TILE_CSS_PX, VOXELS } from "../view3d";
import { font } from "../voxel/news";

// 鐘楼の名前・段と、次の段までの進み具合の札。塔の足元の、カメラの側に立てる。建ち終わったら出さない。
// 名前の札と違って町の中に置き、前を通る人や手前の建物に隠れるようにする。
// 2D の町（client/src/plaza-view.ts の BellTower）と同じく、段が上がると、その段のところに白い光を出して消す。

// 札の大きさ（自分と同じ距離で見たときの CSS px）と、絵の細かさ。
const SIGN = { width: 104, height: 46 };
const SHARP = 3;
const PER_VOXEL = TILE_CSS_PX / VOXELS;
// 塔の四角の縁と札の間、札の真ん中の高さ（ボクセル）。
const APART = 8;
const HEIGHT = 14;
// 段ごとの塔の高さ（ボクセル）。形は client/src/voxel/pieces.ts の belfry。
export const TOPS = [0, 40, 66, 90, 122, 172] as const;
const FLASH_MS = 800;
const FLASH_WIDTH = 60;

// 札を何倍に縮めるか。自分の目線では札のすぐ前まで行けるので、画面の上で SIGN より大きくならないようにする。
// share は目線に寄った割合（0〜1）、away はカメラから札までの距離、height は画面の高さ（CSS px）。
export function shrunk(share: number, away: number, fov: number, height: number): number {
  const full = (height * PER_VOXEL) / (2 * Math.tan(MathUtils.degToRad(fov / 2)));
  return 1 - share * (1 - Math.min(1, away / full));
}

export class BelfrySign {
  private readonly canvas = document.createElement("canvas");
  private readonly map: CanvasTexture;
  private readonly sign: Sprite;
  private readonly center: { readonly x: number; readonly z: number };
  private readonly half: { readonly x: number; readonly z: number };
  private drawnFor: Facility | undefined;
  private flash: { readonly mesh: Mesh<BoxGeometry, MeshBasicMaterial>; readonly startedAt: number } | undefined;

  constructor(private readonly scene: Scene, rect: TileRect) {
    this.half = { x: (rect.width / 2) * VOXELS, z: (rect.height / 2) * VOXELS };
    this.center = { x: rect.x * VOXELS + this.half.x, z: rect.y * VOXELS + this.half.z };
    this.canvas.width = SIGN.width * SHARP;
    this.canvas.height = SIGN.height * SHARP;
    this.map = new CanvasTexture(this.canvas);
    this.map.colorSpace = SRGBColorSpace;
    // 角の透明なところが、後ろの半透明の物（段の光・人を隠す建物）を切り抜かないように、奥行きは書かない。
    this.sign = new Sprite(new SpriteMaterial({ map: this.map, fog: false, depthWrite: false }));
    this.sign.visible = false;
    scene.add(this.sign);
  }

  // facility は、町に入るまで undefined。share と height は shrunk を見る。
  show(facility: Facility | undefined, outdoor: boolean, camera: PerspectiveCamera, share = 0, height = 1): void {
    this.sign.visible = outdoor && facility !== undefined && !facilityDone(facility);
    if (facility !== undefined && facility !== this.drawnFor) {
      if (this.drawnFor !== undefined && facility.stage > this.drawnFor.stage) this.light(facility.stage);
      this.drawnFor = facility;
      this.draw(facility);
    }
    // 塔の四角のすぐ外の、カメラに近い側。
    const dx = camera.position.x - this.center.x, dz = camera.position.z - this.center.z, away = Math.hypot(dx, dz) || 1;
    const out = (Math.abs(dx) * this.half.x + Math.abs(dz) * this.half.z) / away + APART;
    this.sign.position.set(this.center.x + (dx / away) * out, HEIGHT, this.center.z + (dz / away) * out);
    const size = shrunk(share, camera.position.distanceTo(this.sign.position), camera.fov, height);
    this.sign.scale.set((SIGN.width / PER_VOXEL) * size, (SIGN.height / PER_VOXEL) * size, 1);
    if (this.flash === undefined) return;
    const left = 1 - (performance.now() - this.flash.startedAt) / FLASH_MS;
    this.flash.mesh.visible = outdoor;
    this.flash.mesh.material.opacity = Math.max(0, left);
    if (left <= 0) this.putOut();
  }

  // 確かめるスクリプトが読む、札の文と進み具合（0〜1）と、光っているか。
  drawn() {
    if (!import.meta.env.DEV || !this.sign.visible || this.drawnFor === undefined) return null;
    // カメラに正対する札の対角の 2 点。
    const corners = (camera: Camera) => {
      const { position, scale } = this.sign;
      return [-0.5, 0.5].map(k => scale.clone().setZ(0).multiplyScalar(k).applyQuaternion(camera.quaternion).add(position));
    };
    return { label: facilityLabel(this.drawnFor), bar: facilityFraction(this.drawnFor), lit: this.flash !== undefined, corners };
  }

  private draw(facility: Facility): void {
    const g = this.canvas.getContext("2d")!, { width, height } = SIGN;
    g.setTransform(SHARP, 0, 0, SHARP, 0, 0);
    g.clearRect(0, 0, width, height);
    g.fillStyle = roleHex("surface-well");
    g.globalAlpha = 0.88;
    g.beginPath();
    g.roundRect(0, 0, width, height, 12);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = roleHex("nameplate-text");
    g.font = font(600, 16);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(facilityLabel(facility), width / 2, 18);
    const bar = { left: 12, top: 32, width: width - 24, height: 6 };
    g.fillStyle = colorHex("ink-mid");
    g.fillRect(bar.left, bar.top, bar.width, bar.height);
    g.fillStyle = roleHex("positive");
    g.fillRect(bar.left, bar.top, bar.width * facilityFraction(facility), bar.height);
    this.map.needsUpdate = true;
  }

  private light(stage: number): void {
    this.putOut();
    const top = TOPS[stage] ?? 0, height = top - (TOPS[stage - 1] ?? 0);
    const mesh = new Mesh(new BoxGeometry(FLASH_WIDTH, height, FLASH_WIDTH), new MeshBasicMaterial({ color: 0xffffff, transparent: true, fog: false }));
    mesh.position.set(this.center.x, top - height / 2, this.center.z);
    this.scene.add(mesh);
    this.flash = { mesh, startedAt: performance.now() };
  }

  private putOut(): void {
    if (this.flash === undefined) return;
    this.scene.remove(this.flash.mesh);
    this.flash.mesh.geometry.dispose();
    this.flash.mesh.material.dispose();
    this.flash = undefined;
  }
}
