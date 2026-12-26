import "./door-fade.css";

// 扉をくぐって別のマップに移ったとき、暗いところから明るくする。時間は 2D の町（client/src/town-scene.ts の enter）と同じ。
const FADE_MS = 300;

export class DoorFade {
  private readonly curtain = document.createElement("div");
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private playing: Animation | undefined;

  constructor(parent: HTMLElement) {
    this.curtain.className = "door-fade";
    parent.append(this.curtain);
  }

  // 幕の濃さは CSS で 0 にしてあり、暗くするのは動きの間だけ。続けてくぐったら、前の動きを取り消してはじめから見せる。
  play(): void {
    if (this.calm.matches) return;
    this.playing?.cancel();
    this.playing = this.curtain.animate([{ opacity: 1 }, { opacity: 0 }], FADE_MS);
  }
}
