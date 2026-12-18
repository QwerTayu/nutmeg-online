import { avatarIcon } from "./avatar";
import type { MemberId, Visitor } from "@nutmeg/shared";
import { element } from "./element";
import { type OnlineRow, avatarHue, namesThatFit } from "./online";
import { visitSpan, visitTotal } from "./visitors";

// 名前と名前の間（index.html の #online-names の gap と同じ）。
const NAME_GAP = 8;

// 上の段の「町にいる人」。人数と、入るだけの名前を 1 行に出す。押すと、全員の名前と今いる区画の一覧と、今日来た人を開く。
// 一覧は、もう一度押すか「閉じる」か、町をタップすると閉じる（丸はそのまま歩く）。名前は文字としてだけ出す。
export class OnlineBar {
  private readonly button = element("online", HTMLButtonElement);
  private readonly count = element("online-count", HTMLSpanElement);
  private readonly names = element("online-names", HTMLSpanElement);
  private readonly more = element("online-more", HTMLSpanElement);
  private readonly panel = element("online-list", HTMLDivElement);
  private readonly list = element("online-rows", HTMLUListElement);
  private readonly visitStatus = element("visit-status", HTMLParagraphElement);
  private readonly visitRows = element("visit-rows", HTMLUListElement);
  private readonly requestHistory: () => void;
  private shownKey = "";
  private rows: readonly OnlineRow[] = [];

  // requestHistory は、一覧を開いたときに、今日来た人をサーバーに頼む。返事は showHistory に渡す。
  constructor(requestHistory: () => void) {
    this.requestHistory = requestHistory;
    this.button.addEventListener("click", () => this.toggle(this.panel.hidden !== false));
    element("online-close", HTMLButtonElement).addEventListener("click", () => this.toggle(false));
    document.getElementById("menu-button")?.addEventListener("click", () => this.toggle(false));
    document.getElementById("game")?.addEventListener("pointerdown", () => this.toggle(false));
    // 画面の幅が変わると、1 行に入る名前の数も変わる。
    window.addEventListener("resize", () => this.fit());
  }

  show(rows: readonly OnlineRow[]): void {
    this.button.hidden = false;
    const key = JSON.stringify(rows);
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.rows = rows;
    this.count.textContent = `町に ${rows.filter(row => !row.bot).length} 人`;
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

  // 今日来た人を、サーバーが並べた順（まだいる人が先）に、来た・帰った時刻と、これまでの日数・合わせた時間を添えて出す。
  showHistory(visitors: readonly Visitor[], you: MemberId | null): void {
    this.visitRows.replaceChildren(
      ...visitors.map(({ memberId, name, visits, days, totalMs }) => {
        const item = document.createElement("li");
        item.dataset.memberId = memberId;
        const spans = document.createElement("span");
        spans.className = "spans";
        spans.append(
          ...visits.map((visit) => {
            const span = document.createElement("span");
            span.textContent = visitSpan(visit);
            return span;
          }),
        );
        const total = document.createElement("span");
        total.className = "total";
        total.textContent = visitTotal(days, totalMs);
        item.append(who({ memberId, name, hue: avatarHue(memberId), you: memberId === you }), spans, total);
        return item;
      }),
    );
    this.visitStatus.textContent = "まだ誰も来ていません";
    this.visitStatus.hidden = visitors.length > 0;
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
    this.more.textContent = this.rows.slice(shown).some(row => row.bot) ? "一覧" : `ほか ${chips.length - shown} 人`;
    this.more.hidden = shown === chips.length;
  }

  // 開くたびに、今日来た人を頼み直す。初めて開いたときは、返事が来るまで「読んでいます」と出す。
  private toggle(open: boolean): void {
    const opening = open && this.panel.hidden;
    this.panel.hidden = !open;
    this.button.setAttribute("aria-expanded", String(open));
    if (!opening) return;
    if (this.visitRows.children.length === 0) {
      this.visitStatus.textContent = "読んでいます";
      this.visitStatus.hidden = false;
    }
    this.requestHistory();
  }
}

// アイコンと名前。自分には「（自分）」を付ける。
function who({ memberId, name, hue, you, bot }: Pick<OnlineRow, "memberId" | "bot" | "name" | "hue" | "you">): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "who";
  const dot = document.createElement("i");
  dot.style.background = `hsl(${hue} 65% 60%)`;
  if (you) dot.classList.add("you");
  void avatarIcon(memberId).then(icon => {
    if (!icon) return;
    const copy = icon.cloneNode() as HTMLCanvasElement;
    copy.getContext("2d")?.drawImage(icon, 0, 0);
    dot.append(copy);
  });
  span.append(dot, you ? `${name}（自分）` : bot ? `${name}（ボット）` : name);
  return span;
}
