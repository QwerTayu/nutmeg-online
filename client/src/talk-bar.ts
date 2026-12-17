import {
  type ClientMessage,
  MAX_SAY_LENGTH,
  STAMPS,
  STAMP_IDS,
  TALK_WINDOW_MS,
  type TalkLog,
  admitTalk,
  normalizeSay,
  talkOpensAt,
} from "@nutmeg/shared";

// サーバーは届いた時刻で連投を数え、こちらは送った時刻で数える。届くまでの遅れが毎回少し違っても、
// サーバーに捨てられる分を送らないように、窓を長めに取る。
const WINDOW_MS = TALK_WINDOW_MS + 500;

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`index.html に #${id} がない`);
  return found;
}

// 画面の下の、吹き出しを打つ欄・送るボタン・スタンプのボタンとパレット。
// つながっていない間と、連投の上限に当たっている間は、ボタンを止める。欄は止めず、打った文は残す。
export class TalkBar {
  private readonly send: (message: ClientMessage) => void;
  private readonly form = element("talk", HTMLFormElement);
  private readonly input = element("say", HTMLInputElement);
  private readonly sendButton = element("send", HTMLButtonElement);
  private readonly stampButton = element("stamp-button", HTMLButtonElement);
  private readonly palette = element("palette", HTMLDivElement);
  private readonly stampButtons: HTMLButtonElement[] = [];
  private log: TalkLog = [];
  private open = false;
  private reopenTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(send: (message: ClientMessage) => void) {
    this.send = send;
    // maxLength は UTF-16 で数えるので、絵文字を打っても MAX_SAY_LENGTH 字を超えない。
    this.input.maxLength = MAX_SAY_LENGTH;
    for (const id of STAMP_IDS) {
      const { emoji, label } = STAMPS[id];
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.stamp = id;
      button.textContent = emoji;
      button.title = label;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => {
        this.talk({ t: "stamp", id });
        this.togglePalette(false);
      });
      this.stampButtons.push(button);
    }
    this.palette.replaceChildren(...this.stampButtons);

    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = normalizeSay(this.input.value);
      if (text !== null && this.talk({ t: "say", text })) this.input.value = "";
    });
    this.stampButton.addEventListener("click", () => this.togglePalette(this.palette.hidden !== false));
    // 町をタップしたら、パレットを閉じる（丸はそのまま歩く）。
    document.getElementById("game")?.addEventListener("pointerdown", () => this.togglePalette(false));
    this.refresh();
  }

  show(): void {
    this.form.hidden = false;
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.refresh();
  }

  // つながっていて、連投の上限に当たっていなければ送る。送ったかを返す。
  private talk(message: ClientMessage): boolean {
    if (!this.open) return false;
    const log = admitTalk(this.log, Date.now(), WINDOW_MS);
    if (log === null) return false;
    this.log = log;
    this.send(message);
    this.refresh();
    return true;
  }

  private togglePalette(open: boolean): void {
    this.palette.hidden = !open;
    this.stampButton.setAttribute("aria-expanded", String(open));
  }

  private refresh(): void {
    clearTimeout(this.reopenTimer);
    const now = Date.now();
    const opensAt = talkOpensAt(this.log, now, WINDOW_MS);
    const stopped = !this.open || opensAt > now;
    for (const button of [this.sendButton, this.stampButton, ...this.stampButtons]) button.disabled = stopped;
    if (stopped) this.togglePalette(false);
    if (opensAt > now) this.reopenTimer = setTimeout(() => this.refresh(), opensAt - now);
  }
}
