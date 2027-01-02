import { element } from "../element";

// 左下の、自分の目線に切り替えるボタン（client/index.html の #eyes）。自分の目線の間は、回すボタンを隠し、「上から見る」を出す。
// 指で使う端末では、ふだんは出さず、代わりにメニューの「自分の目線で見る」（#eyes-menu）を出す。両手で持つ操作で、片手で見る画面には要らないため。

export type Shown = "above" | "waiting" | "eyes";
const TEXT: Readonly<Record<Shown, { readonly label: string; readonly word: string }>> = {
  above: { label: "自分の目線にする", word: "" },
  waiting: { label: "準備しています", word: "準備しています" },
  eyes: { label: "上から見る", word: "上から見る" },
};

export class EyesSwitch {
  private readonly button = element("eyes", HTMLButtonElement);
  private readonly inMenu = element("eyes-menu", HTMLButtonElement);
  private readonly touch = matchMedia("(pointer: coarse)");
  private readonly word = this.button.querySelector("span")!;
  private readonly turns = ["turn-left", "turn-right"].map(id => element(id, HTMLButtonElement));
  private shown: Shown | undefined;
  private follow = false;

  constructor(press: () => void) {
    const { button } = this;
    // 回すボタンと同じく、触れた瞬間に切り替える。歩いている指があると、ブラウザは click を作らない。
    button.addEventListener("pointerdown", event => { if (event.button === 0) press(); });
    button.addEventListener("click", event => { if (event.detail === 0) press(); });
    // メニューは、押すと閉じる（client/src/menu.ts）。
    this.inMenu.addEventListener("click", () => {
      this.follow = true;
      press();
    });
  }

  // 毎フレーム呼ぶ。変わったときだけ書き換える。open は、今いるところで切り替えられるか。
  show(shown: Shown, open: boolean): void {
    const { button, inMenu } = this, fromMenu = this.touch.matches && shown === "above";
    if (button.hidden === (open && !fromMenu)) button.hidden = !button.hidden;
    if (inMenu.hidden === (open && fromMenu)) inMenu.hidden = !inMenu.hidden;
    // メニューが閉じると、押したボタンが消えてフォーカスを失う。代わりに出たボタンへ移す。
    if (this.follow && !button.hidden) button.focus();
    this.follow = false;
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
