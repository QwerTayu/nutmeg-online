import { FACILITY, type Facility, type NewsItem, type Point } from "@nutmeg/shared";
import Phaser from "phaser";
import { canvasPxPerTownPx } from "./scale";
import { clampScroll, maxScroll, moreBelow, scrollAfterAddedAbove, scrollThumb } from "./scroll";
import { measurer, wrapText } from "./wrap";

// 大きさと位置は町の px（1 マス 32 px）。カメラが 44/32 倍に寄せるので、CSS px ではこの約 1.4 倍になる。
// 文はどれも Phaser の Text で描き、HTML にしない。

// 町の上の四角。check:grow が、画面に収まっているかを見る。
export type Box = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };

// 時計塔の積み木。下の段ほど幅が広い。
const BLOCK_H = 14;
const BASE_W = 56;
const NARROWING = 4;
const BAR_H = 5;
const LABEL_PX = 12;
const CLOCK_R = 9;
// 置き場所の下の端と棒の間、札と積み木の間。
const FOOT_PAD = 3;
const LABEL_GAP = 3;
const STONE = 0xd8b47a;
const MORTAR = 0x5a4632;

// 広場の時計塔（仮の絵）。地図の structures の tower の四角（footprint）に、敷石を敷いて描く。丸は敷石の上を歩けない。
// 建った段は積み木を重ね、まだの段は薄い枠だけを描く。できあがると、てっぺんに時計を描く。
// 積み木の下に「時計塔 2/5」の札と、次の段までの進み具合の棒を出す。段が上がったときは、新しい段を白く光らせる。
export class ClockTower {
  private readonly scene: Phaser.Scene;
  private readonly x: number;
  private readonly baseY: number;
  private readonly blocks: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private readonly bar: Phaser.GameObjects.Graphics;
  private drawnFor: Facility | undefined;

  // footprint は町の px の四角。棒を下の端に寄せ、その上に札と積み木を積む。
  constructor(scene: Phaser.Scene, footprint: Box) {
    this.scene = scene;
    this.x = (footprint.left + footprint.right) / 2;
    scene.add
      .graphics()
      .fillStyle(0x1d2230, 0.25)
      .fillRoundedRect(footprint.left, footprint.top, footprint.right - footprint.left, footprint.bottom - footprint.top, 6);
    this.blocks = scene.add.graphics();
    this.label = scene.add
      .text(this.x, 0, `${FACILITY.name} 0/${FACILITY.stages}`, {
        fontFamily: "sans-serif",
        fontSize: `${LABEL_PX}px`,
        color: "#ffffff",
        stroke: "#1d2230",
        strokeThickness: 3,
        resolution: canvasPxPerTownPx(),
      })
      .setOrigin(0.5, 0);
    const labelTop = footprint.bottom - FOOT_PAD - BAR_H - 1 - this.label.height;
    this.label.setY(labelTop);
    this.baseY = labelTop - LABEL_GAP;
    this.bar = scene.add.graphics();
  }

  show(facility: Facility): void {
    if (facility === this.drawnFor) return;
    const grewTo = this.drawnFor !== undefined && facility.stage > this.drawnFor.stage ? facility.stage : null;
    this.drawnFor = facility;
    this.blocks.clear();
    for (let i = 0; i < FACILITY.stages; i++) {
      const { left, top, width } = this.block(i);
      if (i < facility.stage) {
        this.blocks.fillStyle(STONE).fillRect(left, top, width, BLOCK_H - 1).lineStyle(1, MORTAR).strokeRect(left, top, width, BLOCK_H - 1);
      } else {
        this.blocks.fillStyle(0xffffff, 0.08).fillRect(left, top, width, BLOCK_H - 1).lineStyle(1, 0xffffff, 0.35).strokeRect(left, top, width, BLOCK_H - 1);
      }
    }
    if (facility.stage === FACILITY.stages) {
      const cy = this.baseY - FACILITY.stages * BLOCK_H - CLOCK_R;
      this.blocks
        .fillStyle(0xf5f0e6)
        .fillCircle(this.x, cy, CLOCK_R)
        .lineStyle(2, MORTAR)
        .strokeCircle(this.x, cy, CLOCK_R)
        .lineBetween(this.x, cy, this.x, cy - CLOCK_R + 3)
        .lineBetween(this.x, cy, this.x + CLOCK_R - 4, cy);
    }
    this.label.setText(`${FACILITY.name} ${facility.stage}/${FACILITY.stages}`);
    const barY = this.label.y + this.label.height + 1;
    this.bar
      .clear()
      .fillStyle(0x000000, 0.45)
      .fillRect(this.x - BASE_W / 2, barY, BASE_W, BAR_H)
      .fillStyle(0x7fd17f)
      .fillRect(this.x - BASE_W / 2, barY, BASE_W * this.barFraction(facility), BAR_H);
    if (grewTo !== null) this.flash(grewTo - 1);
  }

  // 札の文と、棒の進み具合（0〜1）と、時計塔の全体（いちばん上の段の枠から棒まで）の四角。
  drawn(): { label: string; bar: number; box: Box } | null {
    const facility = this.drawnFor;
    if (facility === undefined) return null;
    const top = this.block(FACILITY.stages - 1).top - (facility.stage === FACILITY.stages ? CLOCK_R * 2 : 0);
    return {
      label: this.label.text,
      bar: this.barFraction(facility),
      box: { left: this.x - BASE_W / 2, top, right: this.x + BASE_W / 2, bottom: this.label.y + this.label.height + 1 + BAR_H },
    };
  }

  private barFraction({ stage, progress }: Facility): number {
    return stage === FACILITY.stages ? 1 : progress / FACILITY.cost;
  }

  // 下から i 段目（0 から）の積み木。
  private block(i: number): { left: number; top: number; width: number } {
    const width = BASE_W - NARROWING * i;
    return { left: this.x - width / 2, top: this.baseY - (i + 1) * BLOCK_H, width };
  }

  private flash(i: number): void {
    const { left, top, width } = this.block(i);
    const glow = this.scene.add.rectangle(left, top, width, BLOCK_H - 1, 0xffffff).setOrigin(0, 0);
    this.scene.tweens.add({ targets: glow, alpha: 0, duration: 800, onComplete: () => glow.destroy() });
  }
}

const BEZEL = 4;
const PAD = 5;
const HEADER_PX = 9;
const NEWS_PX = 10;
const LINE_SPACING = 2;
// 右の端の、どこを読んでいるかの棒の幅と、下にまだあることを知らせる、文を薄くする帯の高さ。
const THUMB_W = 2;
const FADE_H = 10;
const FADE_STEPS = 5;
const SCREEN = 0x10261a;
const measureNews = measurer(NEWS_PX);

// 広場のモニター。地図の structures の monitor の四角いっぱいに描く。丸はその上を歩けない。
// 新しい速報を上にして、時刻と文を折り返して全部並べ、枠の中に入る分だけを見せる。指で縦になぞる（マウスのホイールを回す）と、
// 古い速報まで送って読める（town-scene.ts）。入りきらないときは、右の端に棒を出し、下にまだあれば下の端を薄くする。
export class NewsMonitor {
  private readonly body: Phaser.GameObjects.Text;
  private readonly thumb: Phaser.GameObjects.Graphics;
  private readonly fade: Phaser.GameObjects.Graphics;
  private readonly box: Box;
  // 文を見せる窓の上の端と高さ。
  private readonly viewTop: number;
  private readonly viewHeight: number;
  private readonly lineHeight: number;
  private drawnFor: readonly NewsItem[] | undefined;
  private content = 0;
  private offset = 0;

  // box は町の px の四角。枠の外側がこの四角に重なる。
  constructor(scene: Phaser.Scene, box: Box) {
    this.box = box;
    const { left, top } = box;
    const width = box.right - left;
    const height = box.bottom - top;
    scene.add
      .graphics()
      .fillStyle(0x2b2f3a)
      .fillRoundedRect(left, top, width, height, 4)
      .fillStyle(SCREEN)
      .fillRect(left + BEZEL, top + BEZEL, width - BEZEL * 2, height - BEZEL * 2);
    const textLeft = left + BEZEL + PAD;
    const header = scene.add.text(textLeft, top + BEZEL + PAD - 2, "広場の速報", {
      fontFamily: "sans-serif",
      fontSize: `${HEADER_PX}px`,
      color: "#9fe3a8",
      resolution: canvasPxPerTownPx(),
    });
    this.viewTop = header.y + header.height + 2;
    this.viewHeight = box.bottom - BEZEL - PAD - this.viewTop;
    this.body = scene.add.text(textLeft, this.viewTop, "", {
      fontFamily: "sans-serif",
      fontSize: `${NEWS_PX}px`,
      color: "#d8f5dc",
      lineSpacing: LINE_SPACING,
      resolution: canvasPxPerTownPx(),
    });
    this.lineHeight = this.body.setText("あ").height + LINE_SPACING;
    // 窓の外に送った行は、枠の上と下に出さない。
    const shape = scene.make.graphics({}, false).fillRect(left + BEZEL, this.viewTop, width - BEZEL * 2, this.viewHeight);
    this.body.setMask(shape.createGeometryMask());
    this.fade = scene.add.graphics();
    this.thumb = scene.add.graphics();
  }

  show(news: readonly NewsItem[]): void {
    if (news === this.drawnFor) return;
    const newestBefore = this.drawnFor?.at(-1)?.id;
    this.drawnFor = news;
    // 右の端の棒に、文が重ならないようにする。
    const width = this.box.right - this.box.left - (BEZEL + PAD) * 2 - THUMB_W - 2;
    const lines: string[] = [];
    // 前に描いたときより新しい速報の行の数。上に足されるので、下を読んでいた人の見ているところをその分ずらす。
    let addedLines = 0;
    for (const item of [...news].reverse()) {
      const wrapped = wrapText(`${timeOf(item.at)} ${item.text}`, width, measureNews);
      lines.push(...wrapped);
      if (newestBefore !== undefined && item.id > newestBefore) addedLines += wrapped.length;
    }
    this.body.setText(news.length === 0 ? "速報はまだありません" : lines.join("\n"));
    this.content = this.body.height;
    this.offset = scrollAfterAddedAbove(this.offset, addedLines * this.lineHeight, this.content, this.viewHeight);
    this.place();
  }

  // 町の px の点が、モニターの枠の中か。
  holds({ x, y }: Point): boolean {
    return x >= this.box.left && x < this.box.right && y >= this.box.top && y < this.box.bottom;
  }

  // 文を dy（町の px）だけ上に送る。負なら下に戻す。
  scrollBy(dy: number): void {
    const next = clampScroll(this.offset + dy, this.content, this.viewHeight);
    if (next === this.offset) return;
    this.offset = next;
    this.place();
  }

  // 出している文（窓の外に送った行も含む）と、モニターの枠の四角と、どれだけ送っているか（max はいちばん下まで読んだときの値）。
  drawn(): { text: string; box: Box; scroll: { offset: number; max: number } } {
    return { text: this.body.text, box: this.box, scroll: { offset: this.offset, max: maxScroll(this.content, this.viewHeight) } };
  }

  private place(): void {
    this.body.setY(this.viewTop - this.offset);
    const right = this.box.right - BEZEL - 1;
    const thumb = scrollThumb(this.offset, this.content, this.viewHeight);
    this.thumb.clear();
    if (thumb !== null) {
      this.thumb
        .fillStyle(0xffffff, 0.15)
        .fillRect(right - THUMB_W, this.viewTop, THUMB_W, this.viewHeight)
        .fillStyle(0x9fe3a8, 0.9)
        .fillRect(right - THUMB_W, this.viewTop + thumb.top * this.viewHeight, THUMB_W, thumb.height * this.viewHeight);
    }
    this.fade.clear();
    if (moreBelow(this.offset, this.content, this.viewHeight)) {
      // 色の移り変わり（fillGradientStyle）は WebGL でしか描けないので、濃さを変えた細い帯を重ねる。
      const bottom = this.viewTop + this.viewHeight;
      const width = this.box.right - this.box.left - BEZEL * 2 - THUMB_W - 2;
      for (let i = 1; i <= FADE_STEPS; i++) {
        const h = FADE_H / FADE_STEPS;
        this.fade.fillStyle(SCREEN, i / FADE_STEPS).fillRect(this.box.left + BEZEL, bottom - FADE_H + (i - 1) * h, width, h);
      }
    }
  }
}

// 今日なら「12:34」、ほかの日なら「12/16 12:34」。
function timeOf(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString() ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}
