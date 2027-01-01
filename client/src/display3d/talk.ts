import { type MemberId, SAY_SHOWN_MS, STAMPS, STAMP_SHOWN_MS } from "@nutmeg/shared";
import type { Said, Stamped, TownConnection } from "../connection";
import { element } from "../element";
import type { Covered, Size } from "../framing";
import type { People } from "../people3d/people";
import { stampUrl } from "../stamps";
import { fade, stampScale } from "../talk-time";
import { measurerOf, wrapText } from "../wrap";
import { type Box, type Part, TAIL, type Talk, type TalkSpot, ownHead, placeTalks } from "./talk-layout";
import "./talk.css";

// 3D の町の、頭の上の吹き出しとスタンプ。HTML で作り、町の canvas と名前の札の上に重ねる。
// 出ている時間は 2D の町と同じ（client/src/talk-time.ts）。置く場所は talk-layout.ts が決める。

// 吹き出しの文の幅の上限（CSS px）。見本の .nm-bubble の幅の上限 240 から、左右の余白を引いた。
const MAX_TEXT_WIDTH = 216;
const STAMP_PX = 44;
// 吹き出しの幅の上限（CSS px）。文の幅と、左右の余白（talk.css）。
const WIDEST = MAX_TEXT_WIDTH + 24;
// 吹き出しの下に重なると、読めなくなるもの。右下の小さい地図と、左下の回すボタン。
const OVER_TOWN = ["minimap", "turn"];

// 1 人分の吹き出しとスタンプ。
class Talking {
  private readonly bubble = document.createElement("div");
  private readonly stem = document.createElement("div");
  private readonly stamp = document.createElement("div");
  private said: Said | undefined;
  private stamped: Stamped | undefined;
  private width = 0;
  private height = 0;

  constructor(layer: HTMLElement, private readonly wrap: (text: string) => string) {
    this.bubble.className = "talk-bubble";
    this.stem.className = "talk-stem";
    this.stamp.className = "talk-stamp";
    layer.append(this.stem, this.bubble, this.stamp);
  }

  // 自分の目線の、自分のもの。頭の上ではなく下の欄の上に出すので、しっぽと線を付けない。
  set own(own: boolean) {
    for (const part of [this.bubble, this.stem]) part.toggleAttribute("data-own", own);
  }

  // 出す用意をして、大きさを返す。出さないものは null。
  prepare(said: Said | undefined, stamped: Stamped | undefined, now: number): Pick<Talk, "bubble" | "stamp"> {
    const opacity = said === undefined ? 0 : fade(now - said.at, SAY_SHOWN_MS);
    this.bubble.hidden = opacity === 0;
    let bubble: Part | null = null;
    if (said !== undefined && opacity > 0) {
      if (said !== this.said) {
        this.said = said;
        // 人が書いた文は、HTML として読ませない。
        this.bubble.textContent = this.wrap(said.text);
        this.width = this.bubble.offsetWidth;
        this.height = this.bubble.offsetHeight + TAIL;
      }
      this.bubble.style.opacity = String(opacity);
      this.stem.style.opacity = String(opacity / 2);
      bubble = { at: said.at, width: this.width, height: this.height };
    }
    const age = stamped === undefined ? 0 : now - stamped.at;
    const strength = stamped === undefined ? 0 : fade(age, STAMP_SHOWN_MS);
    this.stamp.hidden = strength === 0;
    let stamp: Part | null = null;
    if (stamped !== undefined && strength > 0) {
      if (stamped !== this.stamped) this.drawStamp(stamped);
      this.stamp.style.opacity = String(strength);
      this.stamp.style.scale = String(stampScale(age));
      stamp = { at: stamped.at, width: STAMP_PX, height: STAMP_PX };
    }
    return { bubble, stamp };
  }

  place(x: number, { left, tip, stem, stampBottom }: TalkSpot): void {
    this.bubble.style.transform = `translate(${left}px, ${tip - this.height}px)`;
    this.bubble.style.setProperty("--tail", `${x - left}px`);
    this.stem.hidden = this.bubble.hidden || stem === 0;
    this.stem.style.transform = `translate(${x}px, ${tip}px) translateX(-50%)`;
    this.stem.style.height = `${stem}px`;
    // 大きくなる動き（scale）は、下の端の真ん中（transform-origin）から広がる。
    this.stamp.style.translate = `${x - STAMP_PX / 2}px ${stampBottom - STAMP_PX}px`;
  }

  remove(): void {
    for (const part of [this.bubble, this.stem, this.stamp]) part.remove();
  }

  drawn() {
    if (!import.meta.env.DEV) return { bubble: null, stem: null, stamp: null };
    const box = (part: HTMLElement) => {
      const { left, right, top, bottom } = part.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const image = this.stamp.querySelector("img");
    return {
      bubble: this.bubble.hidden ? null : { text: this.bubble.textContent, tail: parseFloat(this.bubble.style.getPropertyValue("--tail")), elements: this.bubble.childElementCount, opacity: Number(this.bubble.style.opacity), ...box(this.bubble) },
      stem: this.stem.hidden ? null : box(this.stem),
      stamp: this.stamp.hidden || this.stamped === undefined ? null : { stampId: this.stamped.stampId, hasImage: image !== null && image.naturalWidth > 0, ...box(this.stamp) },
    };
  }

  // Twemoji の絵で描き、読めなければ絵文字の文字で描く。
  private drawStamp(stamped: Stamped): void {
    this.stamped = stamped;
    const image = document.createElement("img");
    image.alt = "";
    image.src = stampUrl(stamped.stampId);
    image.addEventListener("error", () => image.replaceWith(STAMPS[stamped.stampId].emoji), { once: true });
    this.stamp.replaceChildren(image);
  }
}

export class TalkLayer {
  private readonly layer = document.createElement("div");
  private readonly talking = new Map<MemberId, Talking>();
  private readonly wrap: (text: string) => string;
  private avoid: readonly Box[] | undefined;

  constructor(parent: HTMLElement, private readonly town: TownConnection, private readonly people: People) {
    this.layer.className = "talks";
    // 名前の札と同じく、動き続けるので読み上げに出さない。文を声で読むのは client/src/speech.ts。
    this.layer.setAttribute("aria-hidden", "true");
    parent.append(this.layer);
    // 折り返しの幅は、吹き出しの字と同じ書体で測る。
    const sample = document.createElement("div");
    sample.className = "talk-bubble";
    this.layer.append(sample);
    const { fontSize, fontFamily } = getComputedStyle(sample);
    const measure = measurerOf(`${fontSize} ${fontFamily}`);
    sample.remove();
    this.wrap = text => wrapText(text, MAX_TEXT_WIDTH, measure).join("\n");
    // 避けるものの場所は、大きさが変わったとき（隠れたとき・出たときも）と、画面の大きさが変わったときだけ測る。
    const remeasure = () => { this.avoid = undefined; };
    const sizes = new ResizeObserver(remeasure);
    for (const id of OVER_TOWN) sizes.observe(element(id, HTMLElement));
    // 狭い画面では、スタンプのパレットを開くと、小さい地図が大きさを変えずに上へ動く（client/src/minimap.css）。
    sizes.observe(element("palette", HTMLElement));
    sizes.observe(parent);
    window.addEventListener("resize", remeasure);
  }

  // 出ている吹き出しとスタンプを、話した人の頭の上に置く。People の label のあとに呼ぶ。
  // 自分と違うマップにいる人・頭が画面の外にある人のものは出さない。自分の目線の間の自分のものは、下の欄の上に出す。
  show(size: Size, covered: Covered, now: number): void {
    const talks: Talk[] = [];
    for (const memberId of new Set([...this.town.said.keys(), ...this.town.stamped.keys(), ...this.talking.keys()])) {
      const own = this.people.within !== undefined && memberId === this.town.you;
      const head = own ? ownHead(size, covered, this.avoid ??= this.measure(), WIDEST) : this.people.headOf(memberId);
      const said = this.town.said.get(memberId), stamped = this.town.stamped.get(memberId);
      const over = (said === undefined || now - said.at >= SAY_SHOWN_MS) && (stamped === undefined || now - stamped.at >= STAMP_SHOWN_MS);
      if (over || !head?.onScreen) {
        this.talking.get(memberId)?.remove();
        this.talking.delete(memberId);
        continue;
      }
      let talking = this.talking.get(memberId);
      if (talking === undefined) this.talking.set(memberId, talking = new Talking(this.layer, this.wrap));
      talking.own = own;
      talks.push({ id: memberId, head, ...talking.prepare(said, stamped, now) });
    }
    if (talks.length === 0) return;
    this.avoid ??= this.measure();
    const spots = placeTalks(talks, size, covered, this.avoid);
    for (const { id, head } of talks) this.talking.get(id as MemberId)!.place(head.x, spots.get(id)!);
  }

  // 確かめるスクリプト（scripts/check-town3d.ts）が読む、今出ている吹き出しとスタンプ（画面の上の CSS px）。
  drawn() {
    return [...this.talking].map(([memberId, talking]) => ({ memberId, ...talking.drawn() }));
  }

  // 避けているものの場所。測り直していなければ、前に測ったもの。
  avoided(): readonly Box[] {
    return this.avoid ?? [];
  }

  private measure(): Box[] {
    const canvas = this.layer.getBoundingClientRect();
    return OVER_TOWN.map(id => element(id, HTMLElement).getBoundingClientRect())
      .filter(({ width }) => width > 0)
      .map(({ left, right, top, bottom }) => ({ left: left - canvas.left, right: right - canvas.left, top: top - canvas.top, bottom: bottom - canvas.top }));
  }
}
