import { element } from "./element";

// 出ている長さと、出るとき・消えるときに濃さを変える長さ（panels.css の #toast の transition と同じ）。
const SHOWN_MS = 4000;
const FADE_MS = 200;

// 画面の上に、届いた速報を数秒だけ出す。続けて届いたら、新しいものに替えて数え直す。文はそのまま文字として出す。
// タップは町に通す（index.html の pointer-events: none）。
export class Toast {
  private readonly box = element("toast", HTMLDivElement);
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string): void {
    clearTimeout(this.timer);
    this.box.textContent = text;
    this.box.hidden = false;
    // hidden を外したあとに描き直させてから、濃くする。
    void this.box.offsetWidth;
    this.box.classList.add("shown");
    this.timer = setTimeout(() => {
      this.box.classList.remove("shown");
      this.timer = setTimeout(() => {
        this.box.hidden = true;
      }, FADE_MS);
    }, SHOWN_MS);
  }
}
