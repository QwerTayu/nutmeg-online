import { element } from "./element";
import { type OnlineRow, namesThatFit } from "./online";

// 名前と名前の間（index.html の #online-names の gap と同じ）。
const NAME_GAP = 8;

// 上の段の「町にいる人」。人数と、入るだけの名前を 1 行に出す。押すと、全員の名前と今いる区画の一覧を開く。
// 一覧は、もう一度押すか「閉じる」か、町をタップすると閉じる（丸はそのまま歩く）。名前は文字としてだけ出す。
export class OnlineBar {
  private readonly button = element("online", HTMLButtonElement);
  private readonly count = element("online-count", HTMLSpanElement);
  private readonly names = element("online-names", HTMLSpanElement);
  private readonly more = element("online-more", HTMLSpanElement);
  private readonly panel = element("online-list", HTMLDivElement);
  private readonly list = element("online-rows", HTMLUListElement);
  // 前に出した行。変わらなければ、描き直さない。
  private shownKey = "";
  private rows: readonly OnlineRow[] = [];

  constructor() {
    this.button.addEventListener("click", () => this.toggle(this.panel.hidden !== false));
    element("online-close", HTMLButtonElement).addEventListener("click", () => this.toggle(false));
    document.getElementById("menu-button")?.addEventListener("click", () => this.toggle(false));
    document.getElementById("game")?.addEventListener("pointerdown", () => this.toggle(false));
    // 画面の幅が変わると、1 行に入る名前の数も変わる。
    window.addEventListener("resize", () => this.fit());
  }

  // 描くたびに呼ぶ。行が前と同じなら、何もしない。
  show(rows: readonly OnlineRow[]): void {
    this.button.hidden = false;
    const key = JSON.stringify(rows);
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.rows = rows;
    this.count.textContent = `町に ${rows.length} 人`;
    this.names.replaceChildren(...rows.map((row) => who(row)));
    this.list.replaceChildren(
      ...rows.map((row) => {
        const item = document.createElement("li");
        item.dataset.memberId = row.memberId;
        const area = document.createElement("span");
        area.className = "area";
        area.textContent = row.area;
        item.append(who(row), area);
        return item;
      }),
    );
    this.fit();
  }

  // 1 行に入らない名前を隠し、隠した人数を「ほか 2 人」と出す。
  private fit(): void {
    const chips = [...this.names.children].filter((chip) => chip instanceof HTMLElement);
    for (const chip of chips) chip.hidden = false;
    this.more.hidden = false;
    this.more.textContent = `ほか ${this.rows.length} 人`;
    const moreWidth = this.more.getBoundingClientRect().width + NAME_GAP;
    const widths = chips.map((chip) => chip.getBoundingClientRect().width + NAME_GAP);
    const available = this.names.getBoundingClientRect().width + NAME_GAP + moreWidth;
    const shown = namesThatFit(widths, available, moreWidth);
    chips.forEach((chip, i) => {
      chip.hidden = i >= shown;
    });
    this.more.textContent = `ほか ${chips.length - shown} 人`;
    this.more.hidden = shown === chips.length;
  }

  private toggle(open: boolean): void {
    this.panel.hidden = !open;
    this.button.setAttribute("aria-expanded", String(open));
  }
}

// 丸の色の点と名前。自分には「（自分）」を付ける。
function who({ name, hue, you }: OnlineRow): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "who";
  const dot = document.createElement("i");
  dot.style.background = `hsl(${hue} 65% 60%)`;
  if (you) dot.classList.add("you");
  span.append(dot, you ? `${name}（自分）` : name);
  return span;
}
