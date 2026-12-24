import { SAY_SHOWN_MS, STAMPS, STAMP_SHOWN_MS, type StampId, roleHex, roleNumber } from "@nutmeg/shared";
import Phaser from "phaser";
import type { Said, Stamped } from "./connection";
import { canvasPxPerTownPx } from "./scale";
import { stampTextureKey } from "./stamps";
import { measurer, wrapText } from "./wrap";

// 大きさは町の px。カメラが 44/32 倍に寄せるので（client/src/scale.ts）、CSS px ではこの約 1.4 倍になる。
// 吹き出しの字は CSS px で約 18、吹き出しの幅は CSS px で約 200 まで。
const FONT_PX = 13;
const PAD_X = 6;
const PAD_Y = 4;
const MAX_TEXT_WIDTH = 132;
const CORNER = 6;
const TAIL = 5;
const EDGE = 4;
// スタンプは 1 マスの大きさ（CSS px で 44）。出るときに、STAMP_GROW_MS かけて大きくなる。
export const STAMP_PX = 32;
const STAMP_GROW_MS = 150;
// 消える前に、FADE_MS かけて薄くなる。
const FADE_MS = 400;

// 折り返しの幅を測る。吹き出しの字と同じ書体で測る。
const measure = measurer(FONT_PX);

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
export type StampDrawn = {
  readonly stampId: StampId;
  readonly emoji: string;
  readonly hasImage: boolean;
  readonly x: number;
  readonly y: number;
};
// 出す吹き出しやスタンプの、横の範囲と高さ（町の px）と、出た時刻。近くの人の吹き出しと重ならないよう、積むときに使う（client/src/stack.ts）。
export type Extent = { readonly left: number; readonly right: number; readonly height: number; readonly at: number };

// 丸の頭の上の吹き出し。文が替わったときだけ、文と枠を描き直す。文は Phaser の Text で描き、HTML にしない。
// しっぽの先は丸の真上に置き、枠と文は、画面に収まるように横にずらす。
// 近くの人の吹き出しと重ならないよう上げたときは、しっぽの先から頭の上まで細い線（stem）を引き、誰の吹き出しかが分かるようにする。
export class SpeechBubble {
  private readonly box: Phaser.GameObjects.Graphics;
  private readonly tail: Phaser.GameObjects.Graphics;
  private readonly text: Phaser.GameObjects.Text;
  private readonly container: Phaser.GameObjects.Container;
  // 線は、どの吹き出しよりも下に描く（ほかの人の吹き出しの前を横切らない）。
  private readonly stem: Phaser.GameObjects.Graphics;
  private drawnFor: Said | undefined;
  private stemFor = 0;
  private width = 0;
  private height = 0;

  constructor(scene: Phaser.Scene) {
    this.box = scene.add.graphics();
    // 枠の線を隠すように、しっぽは枠の下の端に 1 px かぶせる。
    this.tail = scene.add.graphics().fillStyle(roleNumber("bubble-bg")).fillTriangle(-TAIL, -TAIL - 1, TAIL, -TAIL - 1, 0, 0);
    this.text = scene.add
      .text(0, -TAIL - PAD_Y, "", {
        fontFamily: "sans-serif",
        fontSize: `${FONT_PX}px`,
        color: roleHex("bubble-text"),
        align: "center",
        resolution: canvasPxPerTownPx(),
      })
      .setOrigin(0.5, 1);
    this.container = scene.add.container(0, 0, [this.box, this.tail, this.text]).setDepth(2).setVisible(false);
    this.stem = scene.add.graphics().setDepth(1.5).setVisible(false);
  }

  // said を出す用意をする。出すなら、しっぽの先を x に置いたときの、枠の横の範囲と、しっぽを含めた高さを返す。
  // 出す時間を過ぎていれば隠し、null を返す。
  // 枠は、町の見えている範囲（view）から EDGE 内側に収まるように横にずらす。しっぽが枠の下から外れるほどはずらさない。
  prepare(said: Said | undefined, x: number, now: number, view: Phaser.Geom.Rectangle): Extent | null {
    const alpha = said === undefined ? 0 : fade(now - said.at, SAY_SHOWN_MS);
    this.container.setVisible(alpha > 0).setAlpha(alpha);
    this.stem.setVisible(alpha > 0).setAlpha(alpha);
    if (said === undefined || alpha === 0) return null;
    if (said !== this.drawnFor) this.draw(said);
    const half = this.width / 2;
    const reach = half - CORNER - TAIL;
    const shift = Phaser.Math.Clamp(0, view.left + EDGE - (x - half), view.right - EDGE - (x + half));
    const boxX = Phaser.Math.Clamp(shift, -reach, reach);
    this.box.setX(boxX);
    this.text.setX(boxX);
    return { left: x + boxX - half, right: x + boxX + half, height: this.height, at: said.at };
  }

  // 用意した吹き出しの、しっぽの先を (x, bottom - lift) に置き、吹き出しの上の端の y を返す。
  place(x: number, bottom: number, lift: number): number {
    this.container.setPosition(x, bottom - lift);
    this.stem.setPosition(x, bottom - lift);
    if (lift !== this.stemFor) {
      this.stemFor = lift;
      this.stem.clear();
      if (lift > 0) this.stem.lineStyle(1.5, roleNumber("bubble-text"), 0.5).lineBetween(0, 0, 0, lift);
    }
    return bottom - lift - this.height;
  }

  drawn(): BubbleDrawn | null {
    const { visible, x, y } = this.container;
    const left = x + this.box.x - this.width / 2;
    return visible ? { text: this.text.text, x, y, top: y - this.height, left, right: left + this.width } : null;
  }

  destroy(): void {
    this.container.destroy();
    this.stem.destroy();
  }

  private draw(said: Said): void {
    this.drawnFor = said;
    this.text.setText(wrapText(said.text, MAX_TEXT_WIDTH, measure));
    this.width = this.text.width + PAD_X * 2;
    const height = this.text.height + PAD_Y * 2;
    this.box
      .clear()
      .fillStyle(roleNumber("bubble-bg"))
      .lineStyle(1, roleNumber("bubble-text"), 0.3)
      .fillRoundedRect(-this.width / 2, -TAIL - height, this.width, height, CORNER)
      .strokeRoundedRect(-this.width / 2, -TAIL - height, this.width, height, CORNER);
    this.height = height + TAIL;
  }
}

// 丸の頭の上のスタンプ。読み込んだ Twemoji の SVG で描き、読み込めなかったときは絵文字の文字で描く。
export class StampMark {
  private readonly scene: Phaser.Scene;
  private image: Phaser.GameObjects.Image | undefined;
  private text: Phaser.GameObjects.Text | undefined;
  private shown: StampId | undefined;
  private usingImage = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  // stamped を出す用意をする。出すなら、真ん中を x に置いたときの横の範囲と高さ（大きくなりきったとき）を返す。
  // 出す時間を過ぎていれば隠し、null を返す。
  prepare(stamped: Stamped | undefined, x: number, now: number): Extent | null {
    const age = stamped === undefined ? 0 : now - stamped.at;
    const alpha = stamped === undefined ? 0 : fade(age, STAMP_SHOWN_MS);
    if (stamped === undefined || alpha === 0) {
      this.hide();
      return null;
    }
    const grow = Phaser.Math.Clamp(0.6 + (0.4 * age) / STAMP_GROW_MS, 0.6, 1);
    const key = stampTextureKey(stamped.stampId);
    this.shown = stamped.stampId;
    if (this.scene.textures.exists(key)) {
      this.text?.setVisible(false);
      this.image ??= this.scene.add.image(0, 0, key).setOrigin(0.5, 1).setDepth(3);
      if (this.image.texture.key !== key) this.image.setTexture(key);
      this.image.setVisible(true).setAlpha(alpha).setDisplaySize(STAMP_PX * grow, STAMP_PX * grow);
      this.usingImage = true;
      return { left: x - STAMP_PX / 2, right: x + STAMP_PX / 2, height: STAMP_PX, at: stamped.at };
    }
    this.image?.setVisible(false);
    this.text ??= this.scene.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: `${STAMP_PX}px`, resolution: canvasPxPerTownPx() })
      .setOrigin(0.5, 1)
      .setDepth(3);
    this.text.setVisible(true).setText(STAMPS[stamped.stampId].emoji).setAlpha(alpha).setScale(grow);
    this.usingImage = false;
    return { left: x - this.text.width / 2, right: x + this.text.width / 2, height: this.text.height, at: stamped.at };
  }

  // 用意したスタンプの、下の端の真ん中を (x, bottom) に置く。
  place(x: number, bottom: number): void {
    (this.usingImage ? this.image : this.text)?.setPosition(x, bottom);
  }

  drawn(): StampDrawn | null {
    if (this.shown === undefined) return null;
    const target = this.usingImage ? this.image : this.text;
    if (!target?.visible) return null;
    return { stampId: this.shown, emoji: STAMPS[this.shown].emoji, hasImage: this.usingImage, x: target.x, y: target.y };
  }

  destroy(): void {
    this.image?.destroy();
    this.text?.destroy();
  }

  private hide(): void {
    this.shown = undefined;
    this.usingImage = false;
    this.image?.setVisible(false);
    this.text?.setVisible(false);
  }
}
