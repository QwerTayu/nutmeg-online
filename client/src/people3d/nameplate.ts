import type { MemberId } from "@nutmeg/shared";
import { element } from "../element";
import { avatarHue } from "../online";
import { face } from "../online-bar";
import "./nameplate.css";

// 頭の上の名前の札。人ごとの色の丸（読めたら GitHub のアイコン）と、名前と、ボイスを使えるときだけマイクの印を並べる。
// HTML で作り、町の canvas に重ねる。

export const NAMEPLATE_HEIGHT = 32;

// 札を置く層。町の canvas と同じ大きさで、上に重ねる。
export function nameplateLayer(parent: HTMLElement): HTMLDivElement {
  const layer = document.createElement("div");
  layer.className = "nameplates";
  // 町にいる人の名前は、上の段の一覧で読める。動き続ける札は、読み上げに出さない。
  layer.setAttribute("aria-hidden", "true");
  layer.style.setProperty("--nameplate-height", `${NAMEPLATE_HEIGHT}px`);
  parent.append(layer);
  return layer;
}

export class Nameplate {
  readonly element = document.createElement("div");
  private readonly name = document.createElement("span");
  private readonly mic: SVGSVGElement;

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
    if (this.name.textContent !== name) this.name.textContent = name;
  }

  // on は、マイクが入っているか。ボイスを使えないときと、ボットは undefined（印を出さない）。
  showMic(on: boolean | undefined): void {
    this.mic.toggleAttribute("hidden", on === undefined);
    this.mic.classList.toggle("on", on === true);
    const icon = on ? "#icon-mic" : "#icon-mic-off";
    const use = this.mic.querySelector("use");
    if (use?.getAttribute("href") !== icon) use?.setAttribute("href", icon);
  }

  // 下の端の真ん中を、画面の (x, y) に置く。order が大きい札ほど手前に重ねる。
  place(x: number, y: number, order: number): void {
    this.element.hidden = false;
    this.element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    this.element.style.zIndex = String(order);
  }

  hide(): void {
    this.element.hidden = true;
  }

  // 確かめるスクリプトが読む、今出ている札（画面の上の CSS px）。隠していれば null。
  drawn() {
    if (this.element.hidden) return null;
    const { left, right, top, bottom } = this.element.getBoundingClientRect();
    return {
      left, right, top, bottom,
      name: this.name.textContent,
      hasIcon: this.element.querySelector("canvas") !== null,
      mic: this.mic.hasAttribute("hidden") ? null : this.mic.classList.contains("on"),
    };
  }
}
