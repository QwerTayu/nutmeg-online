import { type NewsItem, type TileRect, roleHex } from "@nutmeg/shared";
import type { CanvasTexture, Group, Mesh, MeshLambertMaterial, PlaneGeometry, Raycaster } from "three";
import { ELEVATION, TILE_CSS_PX, VOXELS } from "../view3d";
import { createMaterials, solidify } from "../voxel/grid";
import { FACE, drawLine, drawPlanks, font, newsFace, text } from "../voxel/news";
import { board } from "../voxel/pieces";
import { clampScroll, maxScroll, moreBelow, scrollAfterAddedAbove, scrollThumb } from "../scroll";
import { measurerOf } from "../wrap";
import { type Row, newsRows } from "./news-rows";

// 広場の速報の掲示板。中身と送り方は 2D の町のモニター（client/src/plaza-view.ts の NewsMonitor）と同じで、見た目は見本の掲示板。
// 新しい速報を上にして折り返して並べ、縦になぞる（ホイールを回す）と、古い速報まで送って読める。

// 2 枚目から下の板に、1 枚に 1 行ずつ書く。長さの単位は、文字の面の絵の px。
const ROWS = FACE.height / FACE.plank - 1;
const VIEW = ROWS * FACE.plank;
// 右の端の、どこを読んでいるかの棒。
const THUMB = { left: 596, width: 8 };
// 文は、行の頭（drawLine の 62）から棒の手前まで。
const TEXT_WIDTH = THUMB.left - 62 - 10;
// 自分と同じ距離にある掲示板で、画面の縦の 1 CSS px が、絵の何 px に当たるか（1 ボクセル = 10 px。見下ろす分だけ縮んで見える）。
const PX_PER_CSS = (10 * VOXELS) / (TILE_CSS_PX * Math.cos(ELEVATION));

export class NewsBoard {
  // 文字の面。掲示板の形（standBoard）に add して使う。
  readonly face: Mesh<PlaneGeometry, MeshLambertMaterial>;
  private readonly map: CanvasTexture;
  private readonly measure = measurerOf(font(700, 38));
  private drawnFor: readonly NewsItem[] | undefined;
  private rows: readonly Row[] = [];
  private offset = 0;
  // 今、いちばん上に出している行。
  private top = 0;

  constructor() {
    this.map = text(FACE.width, FACE.height, drawPlanks);
    this.face = newsFace(this.map);
  }

  show(news: readonly NewsItem[]): void {
    if (news === this.drawnFor) return;
    const newestBefore = this.drawnFor?.at(-1)?.id;
    this.drawnFor = news;
    this.rows = newsRows(news, TEXT_WIDTH, this.measure);
    const added = newestBefore === undefined ? 0 : this.rows.filter(({ id }) => id !== null && id > newestBefore).length;
    this.offset = scrollAfterAddedAbove(this.offset, added * FACE.plank, this.content, VIEW);
    this.draw();
  }

  // caster の光線が、文字の面に表から当たるか。
  holds(caster: Raycaster): boolean {
    return caster.intersectObject(this.face, false).length > 0;
  }

  // 文を、画面の dy（CSS px）だけ上に送る。負なら下に戻す。文は板の継ぎ目に重ならないよう、いつも 1 行ずつ動かす。
  scrollBy(dy: number): void {
    this.offset = clampScroll(this.offset + dy * PX_PER_CSS, this.content, VIEW);
    if (Math.round(this.offset / FACE.plank) !== this.top) this.draw();
  }

  // 確かめるスクリプトが読む、並べている全部の行と、出している行。
  drawn() {
    return { rows: this.rows.map(row => row.text), top: this.top, visible: ROWS, scroll: { offset: this.offset, max: maxScroll(this.content, VIEW) } };
  }

  private get content(): number {
    return this.rows.length * FACE.plank;
  }

  private draw(): void {
    this.top = Math.round(this.offset / FACE.plank);
    const g = (this.map.image as HTMLCanvasElement).getContext("2d")!;
    const offset = this.top * FACE.plank;
    drawPlanks(g);
    this.rows.slice(this.top, this.top + ROWS).forEach((row, i) => {
      // 下にまだあれば、いちばん下の行を薄くして知らせる。
      g.globalAlpha = i === ROWS - 1 && moreBelow(offset, this.content, VIEW) ? 0.45 : 1;
      drawLine(g, row.text, i, row.first);
    });
    g.globalAlpha = 1;
    const thumb = scrollThumb(offset, this.content, VIEW);
    if (thumb !== null) {
      g.fillStyle = roleHex("board-mark");
      g.globalAlpha = 0.25;
      g.fillRect(THUMB.left, FACE.plank, THUMB.width, VIEW);
      g.globalAlpha = 1;
      g.fillRect(THUMB.left, FACE.plank + thumb.top * VIEW, THUMB.width, thumb.height * VIEW);
    }
    this.map.needsUpdate = true;
  }
}

// 掲示板の形を作り、文字の面を付けて、地図の四角 rect の真ん中に置く。文字の面は南を向く。
export function standBoard(face: NewsBoard["face"], rect: TileRect): Group {
  const stand = solidify(board(), createMaterials());
  stand.add(face);
  stand.position.set((rect.x + rect.width / 2) * VOXELS, 0, (rect.y + rect.height / 2) * VOXELS);
  return stand;
}
