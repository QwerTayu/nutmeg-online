import { roleHex } from "@nutmeg/shared";
import Phaser from "phaser";
import type { TownConnection } from "./connection";
import { deviceRatio } from "./scale";
import { TownScene } from "./town-scene";

// 2D の町（Phaser）を parent に出す。3D の町を描けない端末と、URL に ?town3d=0 を付けたときに使う（client/src/main.ts）。
export function startFlatGame(parent: HTMLElement, town: TownConnection, onFrame: () => void): void {
  // 画面いっぱいに描き、カメラで自分の丸のまわりを寄せて見せる（client/src/town-scene.ts）。
  // canvas の大きさは Phaser に任せず、ここで決める（Phaser の RESIZE は、中の細かさを CSS px のままにするため）。
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: roleHex("surface-well"),
    scale: { mode: Phaser.Scale.NONE },
    scene: new TownScene(town),
  });
  game.events.on(Phaser.Core.Events.POST_STEP, onFrame);
  const fit = (): void => fitCanvas(game, parent);
  fit();
  window.addEventListener("resize", fit);
}

// canvas を parent いっぱいの CSS の大きさにし、中は端末の解像度（CSS px の deviceRatio 倍）で描く。
// 画面の大きさが変わるたび（向きを変えたとき、ほかの画面に窓を移したとき）に呼ぶ。シーンは Phaser の resize で知る。
function fitCanvas(game: Phaser.Game, parent: HTMLElement): void {
  const ratio = deviceRatio();
  const width = parent.clientWidth;
  const height = parent.clientHeight;
  game.scale.resize(Math.round(width * ratio), Math.round(height * ratio));
  game.canvas.style.width = `${width}px`;
  game.canvas.style.height = `${height}px`;
  // タップした点を canvas の px に直す倍率を、新しい CSS の大きさで測り直す。
  game.scale.refresh();
}
