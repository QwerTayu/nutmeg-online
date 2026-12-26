import { avatarIcon } from "./avatar";
import type { MemberId, Visitor } from "@nutmeg/shared";
import { element } from "./element";
import { type OnlineRow, avatarHue, membersKey, namesThatFit } from "./online";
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
  private readonly visitSelfNote = element("visit-self-note", HTMLParagraphElement);
  private readonly requestHistory: () => void;
  private shownKey = "";
  private rows: readonly OnlineRow[] = [];
  private members: string | null = null;

  // requestHistory は、一覧を開いたときに、今日来た人をサーバーに頼む。返事は showHistory に渡す。
  constructor(requestHistory: () => void) {
    this.requestHistory = requestHistory;
    const now = element("now-tab", HTMLButtonElement);
    const today = element("today-tab", HTMLButtonElement);
    const switchList = (history: boolean) => {
      this.list.hidden = history;
      element("history", HTMLElement).hidden = !history;
      now.setAttribute("aria-pressed", String(!history));
      today.setAttribute("aria-pressed", String(history));
      element("online-body", HTMLElement).scrollTop = 0;
    };
    now.onclick = () => switchList(false);
    today.onclick = () => switchList(true);
    this.button.addEventListener("click", () => this.toggle(this.panel.hidden !== false));
    element("online-close", HTMLButtonElement).addEventListener("click", () => this.toggle(false));
    document.getElementById("menu-button")?.addEventListener("click", () => this.toggle(false));
    document.getElementById("game")?.addEventListener("pointerdown", () => this.toggle(false));
    // 画面の幅が変わると、1 行に入る名前の数も変わる。
    window.addEventListener("resize", () => this.fit());
  }

  show(rows: readonly OnlineRow[], speakers?: readonly { memberId: string }[]): void {
    this.button.hidden = false;
    const key = JSON.stringify([rows, speakers?.map(s => s.memberId)]);
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.rows = rows;
    // 一覧を開いている間に人が入ったり出たりしたら、今日来た人を頼み直す（開き直さなくても変わる）。
    const members = membersKey(rows);
    const changed = this.members !== null && members !== this.members;
    this.members = members;
    if (changed && !this.panel.hidden) this.requestHistory();
    this.count.textContent = `町に ${rows.filter(row => !row.bot).length} 人`;
    const me = rows.find(row => row.you);
    if (me) element("my-face", HTMLElement).replaceChildren(face(me));
    element("faces", HTMLElement).replaceChildren(...rows.slice(0, 3).map(face));
    this.names.replaceChildren(...rows.map(row => {
      const chip = document.createElement("span");
      chip.textContent = row.bot ? row.name + "（ボット）" : row.name;
      return chip;
    }));
    this.list.replaceChildren(
      ...rows.map((row) => {
        const item = document.createElement("li");
        item.dataset.memberId = row.memberId;
        const area = document.createElement("span");
        area.className = "area";
        area.textContent = row.area;
        item.append(who(row), area);
        if (speakers && !row.bot) {
          const on = speakers.some(s => s.memberId === row.memberId);
          const mic = element("mic-state", HTMLTemplateElement).content.cloneNode(true) as DocumentFragment;
          mic.querySelector("use")?.setAttribute("href", on ? "#icon-mic" : "#icon-mic-off");
          const icon = mic.querySelector("svg")!;
          icon.setAttribute("aria-label", on ? "マイクオン" : "マイクオフ");
          icon.classList.toggle("on", on);
          item.append(mic);
        }
        return item;
      }),
    );
    this.fit();
  }

  // 今日来た人を、サーバーが並べた順（まだいる人が先）に、来た・帰った時刻と、これまでの日数・合わせた時間を添えて出す。
  showHistory(visitors: readonly Visitor[], you: MemberId | null): void {
    const now = Date.now();
    this.visitRows.replaceChildren(
      ...visitors.map(({ memberId, name, visits, days, totalMs }) => {
        const item = document.createElement("li");
        item.dataset.memberId = memberId;
        const spans = document.createElement("span");
        spans.className = "spans";
        spans.append(
          ...visits.map((visit) => {
            const span = document.createElement("span");
            span.textContent = visitSpan(visit, now);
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
    // 町にいる自分が一覧にいないのは、自分が記録を切っているとき。わけを書く。
    this.visitSelfNote.hidden = !(you !== null && this.rows.some((row) => row.you) && !visitors.some((v) => v.memberId === you));
  }

  // 1 行に入らない名前を隠し、隠した人数を「ほか 2 人」と出す。
  fit(): void {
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

type Person = Pick<OnlineRow, "memberId" | "bot" | "name" | "hue" | "you">;

// 名前の前に出す丸。人ごとの色で塗り、GitHub のアイコンを読めたら重ねる。
export function face({ memberId, hue }: Pick<Person, "memberId" | "hue">): HTMLElement {
  const dot = document.createElement("i");
  dot.style.background = `hsl(${hue} 65% 60%)`;
  void avatarIcon(memberId).then(icon => {
    if (!icon) return;
    const copy = icon.cloneNode() as HTMLCanvasElement;
    copy.getContext("2d")?.drawImage(icon, 0, 0);
    dot.append(copy);
  });
  return dot;
}

function who(person: Person): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "who";
  span.append(face(person), person.name);
  if (person.you) span.append("（自分）");
  if (person.bot) {
    const tag = document.createElement("small");
    tag.textContent = "ボット";
    span.append(tag);
  }
  return span;
}
