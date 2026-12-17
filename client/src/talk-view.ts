import { SAY_SHOWN_MS, STAMPS, STAMP_SHOWN_MS } from "@nutmeg/shared";
import Phaser from "phaser";
import type { Said, Stamped } from "./connection";
import { wrapText } from "./wrap";

// 大きさは町の px。カメラが 44/32 倍に寄せるので（client/src/town-scene.ts）、CSS px ではこの約 1.4 倍になる。
// 吹き出しの字は CSS px で約 18、吹き出しの幅は CSS px で約 200 まで。
const FONT_PX = 13;
const PAD_X = 6;
const PAD_Y = 4;
const MAX_TEXT_WIDTH = 132;
const CORNER = 6;
const TAIL = 5;
const EDGE = 4;
// スタンプの絵文字は 1 マスの大きさ（CSS px で 44）。出るときに、STAMP_GROW_MS かけて大きくなる。
const STAMP_FONT_PX = 32;
const STAMP_GROW_MS = 150;
// 消える前に、FADE_MS かけて薄くなる。
const FADE_MS = 400;

// 折り返しの幅を測る。吹き出しの字と同じ書体で測る。
const measurer = document.createElement("canvas").getContext("2d");
if (measurer === null) throw new Error("文の幅を測る canvas が作れない");
measurer.font = `${FONT_PX}px sans-serif`;
const measure = (s: string) => measurer.measureText(s).width;

// 出てから age たったときの濃さ。life の FADE_MS 手前から薄くなり、life で 0（消える）。
function fade(age: number, life: number): number {
  return age >= life ? 0 : Math.min(1, (life - age) / FADE_MS);
}

// 町の上の点。吹き出しは下の端の真ん中（しっぽの先）と、枠の上・左・右の端。スタンプは下の端の真ん中。
export type BubbleDrawn = {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly top: number;
  readonly left: number;
  readonly right: number;
};
export type StampDrawn = { readonly emoji: string; readonly x: number; readonly y: number };

// 丸の頭の上の吹き出し。文が替わったときだけ、文と枠を描き直す。文は Phaser の Text で描き、HTML にしない。
// しっぽの先は丸の真上に置き、枠と文は、画面に収まるように横にずらす。
export class SpeechBubble {
  private readonly box: Phaser.GameObjects.Graphics;
  private readonly tail: Phaser.GameObjects.Graphics;
  private readonly text: Phaser.GameObjects.Text;
  private readonly container: Phaser.GameObjects.Container;
  private drawnFor: Said | undefined;
  private width = 0;
  private height = 0;

  constructor(scene: Phaser.Scene) {
    this.box = scene.add.graphics();
    // 枠の線を隠すように、しっぽは枠の下の端に 1 px かぶせる。
    this.tail = scene.add.graphics().fillStyle(0xffffff).fillTriangle(-TAIL, -TAIL - 1, TAIL, -TAIL - 1, 0, 0);
    this.text = scene.add
      .text(0, -TAIL - PAD_Y, "", { fontFamily: "sans-serif", fontSize: `${FONT_PX}px`, color: "#1d2230", align: "center", resolution: 2 })
      .setOrigin(0.5, 1);
    this.container = scene.add.container(0, 0, [this.box, this.tail, this.text]).setDepth(2).setVisible(false);
  }

  // しっぽの先を (x, bottom) に置いて said を出し、吹き出しの上の端の y を返す。出す時間を過ぎていれば隠し、bottom を返す。
  // 枠は、町の見えている範囲（view）から EDGE 内側に収まるように横にずらす。しっぽが枠の下から外れるほどはずらさない。
  show(said: Said | undefined, x: number, bottom: number, now: number, view: Phaser.Geom.Rectangle): number {
    const alpha = said === undefined ? 0 : fade(now - said.at, SAY_SHOWN_MS);
    this.container.setVisible(alpha > 0);
    if (said === undefined || alpha === 0) return bottom;
    if (said !== this.drawnFor) this.draw(said);
    const half = this.width / 2;
    const reach = half - CORNER - TAIL;
    const shift = Phaser.Math.Clamp(0, view.left + EDGE - (x - half), view.right - EDGE - (x + half));
    const boxX = Phaser.Math.Clamp(shift, -reach, reach);
    this.box.setX(boxX);
    this.text.setX(boxX);
    this.container.setPosition(x, bottom).setAlpha(alpha);
    return bottom - this.height;
  }

  drawn(): BubbleDrawn | null {
    const { visible, x, y } = this.container;
    const left = x + this.box.x - this.width / 2;
    return visible ? { text: this.text.text, x, y, top: y - this.height, left, right: left + this.width } : null;
  }

  destroy(): void {
    this.container.destroy();
  }

  private draw(said: Said): void {
    this.drawnFor = said;
    this.text.setText(wrapText(said.text, MAX_TEXT_WIDTH, measure));
    this.width = this.text.width + PAD_X * 2;
    const height = this.text.height + PAD_Y * 2;
    this.box
      .clear()
      .fillStyle(0xffffff)
      .lineStyle(1, 0x1d2230, 0.3)
      .fillRoundedRect(-this.width / 2, -TAIL - height, this.width, height, CORNER)
      .strokeRoundedRect(-this.width / 2, -TAIL - height, this.width, height, CORNER);
    this.height = height + TAIL;
  }
}

// 丸の頭の上のスタンプ。今は絵文字で描く。
export class StampMark {
  private readonly text: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.text = scene.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: `${STAMP_FONT_PX}px`, resolution: 2 })
      .setOrigin(0.5, 1)
      .setDepth(3)
      .setVisible(false);
  }

  // 下の端の真ん中を (x, bottom) に置いて stamped を出す。出す時間を過ぎていれば隠す。
  show(stamped: Stamped | undefined, x: number, bottom: number, now: number): void {
    const age = stamped === undefined ? 0 : now - stamped.at;
    const alpha = stamped === undefined ? 0 : fade(age, STAMP_SHOWN_MS);
    this.text.setVisible(alpha > 0);
    if (stamped === undefined || alpha === 0) return;
    const grow = Phaser.Math.Clamp(0.6 + (0.4 * age) / STAMP_GROW_MS, 0.6, 1);
    this.text.setText(STAMPS[stamped.stampId].emoji).setPosition(x, bottom).setAlpha(alpha).setScale(grow);
  }

  drawn(): StampDrawn | null {
    const { visible, text, x, y } = this.text;
    return visible ? { emoji: text, x, y } : null;
  }

  destroy(): void {
    this.text.destroy();
  }
}
