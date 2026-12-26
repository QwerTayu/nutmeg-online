import { element } from "../element";
import { ease } from "./board-pose";

// 広場の掲示板に寄っているか。寄る・戻る途中の割合と、左下の「戻る」のボタンを受け持つ。カメラの置き方は board-pose.ts が決める。

// 寄る・戻るのにかかる秒。
const SECONDS = 0.5;
// 板の上に重なって開く欄。
const PANELS = "dialog[open], :is(#menu, #online-list, #palette, .audio-panel):not([hidden])";

export class CloseUp {
  private readonly back = element("board-back", HTMLButtonElement);
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private opened = false;
  // 寄る動きの、時間の割合（0〜1）。
  private progress = 0;
  // 寄る前に、フォーカスがあったところ。
  private before: HTMLElement | undefined;
  // 寄っている間に、フォーカスを「戻る」からほかの欄へ移したか。
  private moved = false;

  // onLeave は、戻り始めるときに呼ぶ。
  constructor(private readonly onLeave: () => void) {
    this.back.addEventListener("click", () => this.leave());
    // 板や地面を押して外れただけのとき（relatedTarget が null）は、移したと見ない。
    this.back.addEventListener("focus", () => { this.moved = false; });
    this.back.addEventListener("blur", event => { this.moved ||= event.relatedTarget !== null; });
    window.addEventListener("keydown", event => {
      // 日本語の変換を取り消す Esc と、板の上に欄を開いている間の Esc では戻らない。
      if (event.key === "Escape" && !event.isComposing && document.querySelector(PANELS) === null) this.leave();
    });
  }

  // 寄っているか。寄る途中も含み、戻る途中は含まない。
  get open(): boolean {
    return this.opened;
  }
  // 人を追う見え方に戻り終えているか。
  get settled(): boolean {
    return !this.opened && this.progress === 0;
  }
  // 寄り終えているか。
  get arrived(): boolean {
    return this.opened && this.progress === 1;
  }

  // before は、掲示板を押す前にフォーカスがあったところ。戻ったときに返す。文字の欄には返さない（スマホではキーボードが開き、PC では矢印キーで歩けなくなる）。
  enter(before: HTMLElement | undefined): void {
    if (this.opened) return;
    this.opened = true;
    this.before = before?.matches("input, textarea, select") ? undefined : before;
    this.back.hidden = false;
    this.back.focus({ preventScroll: true });
  }

  leave(): void {
    if (!this.opened) return;
    this.opened = false;
    // 寄っている間に、ひとことの欄などへ移したフォーカスは動かさない。
    const { activeElement } = document, idle = activeElement === this.back || (activeElement === document.body && !this.moved);
    this.back.hidden = true;
    if (idle && this.before?.isConnected) this.before.focus({ preventScroll: true });
    this.before = undefined;
    this.onLeave();
  }

  // 途中を見せずに、すぐ戻る。
  drop(): void {
    this.leave();
    this.progress = 0;
  }

  // 前のフレームから seconds 秒だけ進め、寄った割合（0〜1。動き出しと止まりぎわをゆっくりにしたもの）を返す。
  advance(seconds: number): number {
    const step = this.calm.matches ? 1 : seconds / SECONDS;
    this.progress = Math.min(1, Math.max(0, this.progress + (this.opened ? step : -step)));
    return ease(this.progress);
  }

  // 「戻る」の右の端と上の端（canvas の左上から、CSS px）。
  backCorner(canvas: DOMRect): { readonly right: number; readonly top: number } {
    const { right, top } = this.back.getBoundingClientRect();
    return { right: right - canvas.left, top: top - canvas.top };
  }
}
