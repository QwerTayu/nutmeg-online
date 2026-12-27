import type { MemberId } from "@nutmeg/shared";
import { element } from "../element";
import { avatarHue } from "../online";
import { face } from "../online-bar";
import "./nameplate.css";

// 頭の上の名前の札。人ごとの色の丸（読めたら GitHub のアイコン）と、名前と、ボイスを使えるときだけマイクの印を並べる。
// 名前を出さないときは、丸だけを、札の真ん中の高さに出す。マイクの印は、丸の右下の隅に小さく重ねる。
// HTML で作り、町の canvas に重ねる。

export const NAMEPLATE_HEIGHT = 32;
// 丸だけを出すときの、縁を含めた大きさ。30 人の広場で 20・22・24 を比べ、後ろの人の頭がいちばん隠れない大きさにした。
export const ICON_SIZE = 20;

// 札を置く層。町の canvas と同じ大きさで、上に重ねる。
export function nameplateLayer(parent: HTMLElement): HTMLDivElement {
  const layer = document.createElement("div");
  layer.className = "nameplates";
  // 町にいる人の名前は、上の段の一覧で読める。動き続ける札は、読み上げに出さない。
  layer.setAttribute("aria-hidden", "true");
  layer.style.setProperty("--nameplate-height", `${NAMEPLATE_HEIGHT}px`);
  layer.style.setProperty("--icon-size", `${ICON_SIZE}px`);
  parent.append(layer);
  return layer;
}

export class Nameplate {
  readonly element = document.createElement("div");
  private readonly name = document.createElement("span");
  private readonly mic: SVGSVGElement;
  // 今出しているマイクの印。まだ決めていなければ null。
  private shownMic: boolean | undefined | null = null;
  private measured: number | undefined;

  constructor(layer: HTMLElement, memberId: MemberId, isYou: boolean) {
    this.element.className = "nameplate";
    this.element.hidden = true;
    this.element.toggleAttribute("data-self", isYou);
    // 一覧のマイクの印（client/src/online-bar.ts）と同じ絵。
    this.mic = (element("mic-state", HTMLTemplateElement).content.cloneNode(true) as DocumentFragment).querySelector("svg")!;
    this.element.append(face({ memberId, hue: avatarHue(memberId) }), this.name, this.mic);
    this.showMic(undefined);
    layer.append(this.element);
  }

  // 名前は、同じ人がつなぎ直すと変わることがある。
  showName(name: string): void {
    if (this.name.textContent === name) return;
    this.name.textContent = name;
    this.measured = undefined;
  }

  // on は、マイクが入っているか。ボイスを使えないときと、ボットは undefined（印を出さない）。毎フレーム呼ばれるので、変わったときだけ書き換える。
  showMic(on: boolean | undefined): void {
    if (on === this.shownMic) return;
    this.shownMic = on;
    if (this.mic.hasAttribute("hidden") !== (on === undefined)) this.measured = undefined;
    this.mic.toggleAttribute("hidden", on === undefined);
    this.mic.classList.toggle("on", on === true);
    const icon = on ? "#icon-mic" : "#icon-mic-off";
    this.mic.querySelector("use")?.setAttribute("href", icon);
  }

  // 札の幅（CSS px）。名前とマイクの印が変わったときだけ測り直す。まだ出していなければ 0。
  get width(): number {
    return this.element.hidden ? 0 : (this.measured ??= this.element.offsetWidth);
  }

  // 下の端の真ん中を、画面の (x, y) に置く。order が大きい札ほど手前に重ねる。named でなければ、丸だけを出す。
  place(x: number, y: number, order: number, named: boolean): void {
    this.element.hidden = false;
    this.element.toggleAttribute("data-named", named);
    this.element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    this.element.style.zIndex = String(order);
  }

  hide(): void {
    this.element.hidden = true;
  }

  // 確かめるスクリプトが読む、今出ている札（画面の上の CSS px）。隠していれば null。
  // 名前とマイクの印は、出ていなければ null。icon は、丸の場所。
  drawn() {
    if (!import.meta.env.DEV || this.element.hidden) return null;
    const box = (part: Element) => {
      const { left, right, top, bottom } = part.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const shown = (part: Element) => part.getClientRects().length > 0;
    // 丸だけの札でマイクが入っているときは、背景の色で「入」を示す。
    const micColor = () => {
      const style = getComputedStyle(this.mic);
      const color = !shown(this.name) && this.mic.classList.contains("on") ? style.backgroundColor : style.color;
      return (color.match(/\d+/g) ?? []).slice(0, 3).reduce((n, part) => n * 256 + Number(part), 0);
    };
    return {
      ...box(this.element),
      name: shown(this.name) ? this.name.textContent : null,
      icon: box(this.element.querySelector("i")!),
      hasIcon: this.element.querySelector("canvas") !== null,
      mic: shown(this.mic) ? { color: micColor(), on: this.mic.classList.contains("on"), ...box(this.mic) } : null,
      order: Number(this.element.style.zIndex),
    };
  }
}
