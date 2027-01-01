import { element } from "../element";

// 左下の、自分の目線に切り替えるボタン（client/index.html の #eyes）。自分の目線の間は、回すボタンを隠し、「上から見る」を出す。

export type Shown = "above" | "waiting" | "eyes";
const TEXT: Readonly<Record<Shown, { readonly label: string; readonly word: string }>> = {
  above: { label: "自分の目線にする", word: "" },
  waiting: { label: "準備しています", word: "準備しています" },
  eyes: { label: "上から見る", word: "上から見る" },
};

export class EyesSwitch {
  private readonly button = element("eyes", HTMLButtonElement);
  private readonly word = this.button.querySelector("span")!;
  private readonly turns = ["turn-left", "turn-right"].map(id => element(id, HTMLButtonElement));
  private shown: Shown | undefined;

  constructor(press: () => void) {
    const { button } = this;
    // 回すボタンと同じく、触れた瞬間に切り替える。歩いている指があると、ブラウザは click を作らない。
    button.addEventListener("pointerdown", event => { if (event.button === 0) press(); });
    button.addEventListener("click", event => { if (event.detail === 0) press(); });
  }

  // 毎フレーム呼ぶ。変わったときだけ書き換える。open は、今いるところで切り替えられるか。
  show(shown: Shown, open: boolean): void {
    const { button } = this;
    if (button.hidden === open) button.hidden = !open;
    if (shown === this.shown) return;
    this.shown = shown;
    const { label, word } = TEXT[shown];
    button.setAttribute("aria-label", label);
    button.dataset.shown = shown;
    // disabled にすると、キーボードで押したときにフォーカスが外れる。
    button.setAttribute("aria-disabled", String(shown === "waiting"));
    this.word.textContent = word;
    for (const turn of this.turns) turn.hidden = shown === "eyes";
  }
}
