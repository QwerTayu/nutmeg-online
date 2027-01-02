import { isRecord } from "@nutmeg/shared";
import { element } from "./element";
import { preparePush, welcomePush, loadPush } from "./push";

const ERRORS = {
  401: "ログインが切れました。読み直してください",
  404: "メンバーの表にいないので、切り替えられません",
  other: "サーバーにつながりませんでした。もう一度試してください",
} as const;

// 初回はメニューと同じ欄を使う。保存するまではメニューの change を登録しない。
export async function welcome(): Promise<void> {
  const response = await fetch("/auth/me/activity");
  if (response.status === 404) return;
  if (!response.ok) throw new Error(ERRORS.other);
  const data = await response.json();
  if (!isRecord(data) || typeof data.org !== "string" || typeof data.confirmed !== "boolean") throw new Error(ERRORS.other);
  if (data.confirmed) return;

  const dialog = element("welcome", HTMLDialogElement);
  const settings = element("settings", HTMLDivElement);
  const error = element("save-error", HTMLParagraphElement);
  const button = element("enter", HTMLButtonElement);
  const activity = element("activity-opt-in", HTMLInputElement);
  const visits = element("visits-opt-in", HTMLInputElement);
  element("activity-note", HTMLParagraphElement).textContent = activityDescription(data.org);
  for (const input of [activity, visits]) {
    input.checked = true;
    input.disabled = false;
  }
  error.before(settings);
  preparePush();
  dialog.oncancel = (event) => event.preventDefault();
  // 前に別の人がこの端末で入っていたら、船の画面が出ている。
  window.loading.end();
  dialog.showModal();
  await new Promise<void>((resolve) => {
    button.onclick = async () => {
      button.disabled = activity.disabled = visits.disabled = true;
      error.hidden = true;
      if (!await welcomePush()) {
        button.disabled = activity.disabled = visits.disabled = false;
        return;
      }
      const saved = await fetch("/auth/me/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optIn: activity.checked, recordVisits: visits.checked }),
      }).catch(() => null);
      if (!saved?.ok) {
        error.textContent = saved?.status === 401 ? ERRORS[401] : ERRORS.other;
        error.hidden = false;
        error.scrollIntoView({ block: "nearest" });
        button.disabled = activity.disabled = visits.disabled = false;
        return;
      }
      dialog.close();
      element("other-town", HTMLButtonElement).before(settings);
      resolve();
    };
  });
}

function activityDescription(org: string): string {
  return `オンにすると、GitHub の push・PR のマージ・レビュー（${org} の Organization）を読み、オンにしたあとの分を町の資源にします。`;
}

// 右上の「メニュー」。活動を読む希望と、町に来た時刻を記録するかの切り替えと、「ログアウト」を出す。
export class Menu {
  private readonly button = element("menu-button", HTMLButtonElement);
  private readonly panel = element("menu", HTMLDivElement);
  private readonly switches: readonly Switch[];

  constructor() {
    const activityNote = element("activity-note", HTMLParagraphElement);
    this.switches = [
      // サーバー（GET・POST /auth/me/activity）が返すのは { optedInAt, org }。optedInAt はオンにした時刻で、オフなら null。
      // 読んだ org で、何を読むかの一文も書き直す。
      new Switch("/auth/me/activity", "activity-opt-in", "activity-error", (data) => {
        if (!isRecord(data) || typeof data.org !== "string") return null;
        const { optedInAt } = data;
        if (optedInAt !== null && typeof optedInAt !== "number") return null;
        activityNote.textContent = activityDescription(data.org);
        return optedInAt !== null;
      }),
      // サーバー（GET・POST /auth/me/visits）が返すのは { optIn }。
      new Switch("/auth/me/visits", "visits-opt-in", "visits-error", (data) =>
        isRecord(data) && typeof data.optIn === "boolean" ? data.optIn : null,
      ),
    ];
    this.button.addEventListener("click", () => this.toggle(this.panel.hidden !== false));
    // 町をタップしたら閉じる（丸はそのまま歩く）。
    document.getElementById("game")?.addEventListener("pointerdown", () => this.toggle(false));
    // 町にいる人の一覧を開いたら閉じる。
    document.getElementById("online")?.addEventListener("click", () => this.toggle(false));
    // 姿を選ぶ画面を開いたときと、自分の目線に切り替えたときも閉じる。
    document.getElementById("change-look")?.addEventListener("click", () => this.toggle(false));
    document.getElementById("eyes-menu")?.addEventListener("click", () => this.toggle(false));
  }

  show(): void {
    this.button.hidden = false;
  }

  private toggle(open: boolean): void {
    this.panel.hidden = !open;
    this.button.setAttribute("aria-expanded", String(open));
    if (open) for (const setting of this.switches) setting.load();
    if (open) void loadPush();
  }
}

// メニューの切り替え 1 つ。開くたびにサーバー（url の GET）から今の値を読み、押したら POST { optIn } で送る。
// 読み終わるまでと、送っている間は、切り替えを止める。read は、サーバーの返事からオンかを読み、読めなければ null を返す。
class Switch {
  private readonly url: string;
  private readonly input: HTMLInputElement;
  private readonly error: HTMLParagraphElement;
  private readonly read: (data: unknown) => boolean | null;
  // サーバーが最後に返した値。送れなかったら、ここに戻す。
  private saved = false;

  constructor(url: string, inputId: string, errorId: string, read: (data: unknown) => boolean | null) {
    this.url = url;
    this.input = element(inputId, HTMLInputElement);
    this.error = element(errorId, HTMLParagraphElement);
    this.read = read;
    this.input.addEventListener("change", () => {
      const optIn = this.input.checked;
      void this.ask(() =>
        fetch(this.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ optIn }) }),
      );
    });
  }

  load(): void {
    void this.ask(() => fetch(this.url));
  }

  // サーバーに聞き、返ってきた値を出す。聞けなければ、わけを出し、切り替えはサーバーが最後に返した値に戻す。
  private async ask(request: () => Promise<Response>): Promise<void> {
    this.input.disabled = true;
    this.error.hidden = true;
    const response = await request().catch(() => null);
    const on = response?.ok ? this.read(await response.json().catch(() => null)) : null;
    if (on === null) {
      this.input.checked = this.saved;
      this.error.textContent = response?.status === 401 || response?.status === 404 ? ERRORS[response.status] : ERRORS.other;
      this.error.hidden = false;
      // D1 にいない人は、何度押しても切り替えられない。
      this.input.disabled = response?.status === 404;
      return;
    }
    this.saved = on;
    this.input.checked = on;
    this.input.disabled = false;
  }
}
