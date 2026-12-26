import { type NewsItem, roleHex } from "@nutmeg/shared";
import type { CanvasTexture, Mesh, MeshLambertMaterial, PlaneGeometry, Raycaster, Vector3 } from "three";
import { ELEVATION, TILE_CSS_PX, VOXELS } from "../view3d";
import { FACE, drawLine, drawPlanks, font, newsFace, text } from "../voxel/news";
import { clampScroll, maxScroll, moreBelow, scrollAfterAddedAbove, scrollThumb } from "../scroll";
import { measurerOf } from "../wrap";
import { linesPerPlank } from "./board-pose";
import { type Row, newsRows } from "./news-rows";

// 広場の速報の掲示板。中身と送り方は 2D の町のモニター（client/src/plaza-view.ts の NewsMonitor）と同じで、見た目は見本の掲示板。
// 新しい速報を上にして折り返して並べ、縦になぞる（ホイールを回す）と、古い速報まで送って読める。
// 掲示板に寄っている間（close-up.ts）は、同じ板の絵に小さい字で書き直した面を、上に重ねる。

// 長さの単位は、文字の面の絵の px（FACE）。文は、2 枚目から下の板に書く。
const VIEW = FACE.height - FACE.plank;
// 右の端の、どこを読んでいるかの棒の幅。
const THUMB = 8;
// 自分と同じ距離にある掲示板で、画面の縦の 1 CSS px が、絵の何 px に当たるか（1 ボクセル = 10 px。見下ろす分だけ縮んで見える）。
const PX_PER_CSS = (10 * VOXELS) / (TILE_CSS_PX * Math.cos(ELEVATION));
// 寄ったときの絵の、横の px の上限。
const WIDEST = 4096;
// 寄る途中の、字を書き直した面を濃くし始めるところと、濃くし終えるところ（寄った割合）。
const SWAP = [0.3, 0.6] as const;
// 重ねる面を、もとの面から離す長さ（ボクセル）。
export const LIFT = 0.1;

// 文の書き方。perPlank は板 1 枚に書く行の数、left は文の左の端、thumb は棒の左の端、pale は木目を薄くする割合、write は上から i 行目を書く関数。
type Style = {
  readonly perPlank: number;
  readonly font: string;
  readonly left: number;
  readonly thumb: number;
  readonly pale: number;
  readonly write: (g: CanvasRenderingContext2D, row: Row, i: number) => void;
};

// 遠くから見るとき。板 1 枚に 1 行ずつ書く。
const FAR: Style = { perPlank: 1, font: font(700, 38), left: 62, thumb: 596, pale: 0, write: (g, row, i) => drawLine(g, row.text, i, row.first) };

// 寄ったとき。板 1 枚に perPlank 行ずつ、継ぎ目（板の下の 6 px）をよけて書く。棒は、額縁の柱に隠れないところ（右の端から 20 px より内）に置く。
function fine(perPlank: number): Style {
  const pitch = FACE.plank / perPlank, size = Math.min(38, pitch * 0.72), mark = Math.round(size * 0.45), left = 26 + mark + size * 0.5;
  return {
    perPlank, left, thumb: 586, pale: 0.4,
    font: font(600, size),
    write: (g, row, i) => {
      const middle = FACE.plank + (i + 0.5) * pitch - 4;
      g.fillStyle = roleHex("board-text");
      g.fillText(row.text, left, middle + size * 0.36);
      if (!row.first) return;
      g.fillStyle = roleHex("board-mark");
      g.fillRect(26, middle - mark / 2, mark, mark);
    },
  };
}

// 板の絵 1 枚と、そこに並べる文。sharp は、絵の 1 px を canvas の何 px で描くか。
class Sheet {
  readonly map: CanvasTexture;
  // 出せる行の数。
  private readonly visible: number;
  private readonly pitch: number;
  private readonly measure: (s: string) => number;
  private drawnFor: readonly NewsItem[] | undefined;
  private rows: readonly Row[] = [];
  private offset = 0;
  // 今、いちばん上に出している行。
  private top = 0;

  constructor(private readonly style: Style, sharp = 1) {
    this.pitch = FACE.plank / style.perPlank;
    this.visible = Math.round(VIEW / this.pitch);
    this.measure = measurerOf(style.font);
    this.map = text(Math.round(FACE.width * sharp), Math.round(FACE.height * sharp), g => {
      g.scale(sharp, sharp);
      drawPlanks(g);
    });
  }

  show(news: readonly NewsItem[]): void {
    if (news === this.drawnFor) return;
    const newestBefore = this.drawnFor?.at(-1)?.id;
    this.drawnFor = news;
    // 文は、行の頭から棒の手前まで。
    this.rows = newsRows(news, this.style.thumb - this.style.left - 10, this.measure);
    // 文は 1 行ずつ動くので、出ている行で数える。なぞった端数が残っていても、いちばん上を見ていれば新しい速報を出す。
    const added = newestBefore === undefined ? 0 : this.rows.filter(({ id }) => id !== null && id > newestBefore).length;
    this.offset = scrollAfterAddedAbove(this.top * this.pitch, added * this.pitch, this.content, VIEW);
    this.draw();
  }

  // 文を、絵の dy px だけ上に送る。負なら下に戻す。文は板の継ぎ目に重ならないよう、いつも 1 行ずつ動かす。
  scrollBy(dy: number): void {
    this.offset = clampScroll(this.offset + dy, this.content, VIEW);
    if (Math.round(this.offset / this.pitch) !== this.top) this.draw();
  }

  // いちばん上に出している速報の id。いちばん新しいところを見ていれば null。
  get reading(): number | null {
    return this.top === 0 ? null : (this.rows[this.top]?.id ?? null);
  }

  // id の速報を、いちばん上に出す。null なら、いちばん新しいところ。
  startAt(id: number | null): void {
    this.offset = clampScroll(Math.max(0, this.rows.findIndex(row => row.id === id)) * this.pitch, this.content, VIEW);
    this.draw();
  }

  drawn() {
    return { rows: this.rows.map(row => row.text), top: this.top, visible: this.visible, scroll: { offset: this.offset, max: maxScroll(this.content, VIEW) } };
  }

  private get content(): number {
    return this.rows.length * this.pitch;
  }

  private draw(): void {
    this.top = Math.round(this.offset / this.pitch);
    const g = (this.map.image as HTMLCanvasElement).getContext("2d")!;
    const offset = this.top * this.pitch;
    const { pale, thumb: left } = this.style;
    drawPlanks(g);
    if (pale > 0) {
      g.globalAlpha = pale;
      g.fillStyle = roleHex("board-bg");
      g.fillRect(0, FACE.plank, FACE.width, VIEW);
    }
    g.font = this.style.font;
    this.rows.slice(this.top, this.top + this.visible).forEach((row, i) => {
      // 下にまだあれば、いちばん下の行を薄くして知らせる。
      g.globalAlpha = i === this.visible - 1 && moreBelow(offset, this.content, VIEW) ? 0.45 : 1;
      this.style.write(g, row, i);
    });
    g.globalAlpha = 1;
    const thumb = scrollThumb(offset, this.content, VIEW);
    if (thumb !== null) {
      g.fillStyle = roleHex("board-mark");
      g.globalAlpha = 0.25;
      g.fillRect(left, FACE.plank, THUMB, VIEW);
      g.globalAlpha = 1;
      g.fillRect(left, FACE.plank + thumb.top * VIEW, THUMB, thumb.height * VIEW);
    }
    this.map.needsUpdate = true;
  }
}

export class NewsBoard {
  // 文字の面。掲示板の形（TownWorld の board）に add して使う。
  readonly face: Mesh<PlaneGeometry, MeshLambertMaterial>;
  private readonly far = new Sheet(FAR);
  // 寄ったときに重ねる面と、その絵。絵は、寄っている間だけ持つ。
  private readonly over: Mesh<PlaneGeometry, MeshLambertMaterial>;
  private readonly overMaterial: MeshLambertMaterial;
  private near: { readonly sheet: Sheet; readonly faceCss: number; readonly ratio: number } | undefined;
  // 寄っている間に、文を送ったか。
  private scrolled = false;
  private news: readonly NewsItem[] = [];

  constructor() {
    this.face = newsFace(this.far.map);
    this.over = newsFace(this.far.map);
    this.overMaterial = this.over.material;
    this.overMaterial.transparent = true;
    this.overMaterial.depthWrite = false;
    this.over.position.set(0, 0, LIFT);
    this.over.visible = false;
    // 掲示板を半透明にするとき（client/src/town3d-world/veil.ts）に、材質を差し替えさせない。
    this.over.userData.ownOpacity = true;
    this.face.add(this.over);
  }

  show(news: readonly NewsItem[]): void {
    this.news = news;
    this.far.show(news);
    this.near?.sheet.show(news);
  }

  // caster の光線が文字の面に表から当たるところ。当たらなければ undefined。
  hit(caster: Raycaster): Vector3 | undefined {
    return caster.intersectObject(this.face, false)[0]?.point;
  }

  // 画面の上で dy（CSS px）だけなぞった（ホイールを回した）分、文を上に送る。負なら下に戻す。
  scrollBy(dy: number): void {
    if (this.near === undefined) return this.far.scrollBy(dy * PX_PER_CSS);
    this.scrolled = true;
    this.near.sheet.scrollBy((dy * FACE.width) / this.near.faceCss);
  }

  // 寄る途中と、寄っている間に、毎フレーム呼ぶ。share は寄った割合（0〜1）、faceCss は寄り終えたときの面の幅（CSS px）、ratio は端末の px と CSS px の比。
  // 字は、寄り終えたときに絵の 1 px が端末の 1 px に当たる細かさで書く。大きさが変わったら、読んでいた速報から書き直す。
  approach(share: number, faceCss: number, ratio: number): void {
    const { near, overMaterial } = this;
    if (near?.faceCss !== faceCss || near.ratio !== ratio) {
      const sheet = new Sheet(fine(linesPerPlank(faceCss)), Math.min(faceCss * ratio, WIDEST) / FACE.width);
      sheet.show(this.news);
      sheet.startAt((near?.sheet ?? this.far).reading);
      near?.sheet.map.dispose();
      this.near = { sheet, faceCss, ratio };
      overMaterial.map = overMaterial.emissiveMap = sheet.map;
    }
    overMaterial.opacity = Math.min(1, Math.max(0, (share - SWAP[0]) / (SWAP[1] - SWAP[0])));
    this.over.visible = overMaterial.opacity > 0;
  }

  // 戻り始めるとき。寄っている間に送ったら、読んでいた速報を、遠くから見る板にも出す。
  leave(): void {
    if (this.scrolled && this.near !== undefined) this.far.startAt(this.near.sheet.reading);
    this.scrolled = false;
  }

  // 戻り終えたとき。重ねた面を片付ける。
  putAway(): void {
    if (this.near === undefined) return;
    this.over.visible = false;
    this.overMaterial.map = this.overMaterial.emissiveMap = this.far.map;
    this.near.sheet.map.dispose();
    this.near = undefined;
    // 戻る途中になぞった分を、次に寄ったときへ持ち越さない。
    this.scrolled = false;
  }

  // 確かめるスクリプトが読む、並べている全部の行と、出している行。寄っている間は、重ねた面のもの。
  drawn() {
    return (this.near?.sheet ?? this.far).drawn();
  }
}
