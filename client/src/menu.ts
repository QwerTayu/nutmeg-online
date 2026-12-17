import { isRecord } from "@nutmeg/shared";
import { element } from "./element";

// サーバー（GET・POST /auth/me/activity）が返す、活動を読む希望。optedInAt はオンにした時刻で、オフなら null。
type Setting = { readonly optedInAt: number | null; readonly org: string };

const ERRORS = {
  401: "ログインが切れました。読み直してください",
  404: "メンバーの表にいないので、切り替えられません",
  other: "サーバーにつながりませんでした。もう一度試してください",
} as const;

// 右上の「メニュー」。活動を読む希望の切り替えと、何を読むかの一文と、「ログアウト」を出す。
// 開くたびにサーバーから今の希望を読み、読み終わるまでと、切り替えを送っている間は、切り替えを止める。
export class Menu {
  private readonly button = element("menu-button", HTMLButtonElement);
  private readonly panel = element("menu", HTMLDivElement);
  private readonly optIn = element("activity-opt-in", HTMLInputElement);
  private readonly note = element("activity-note", HTMLParagraphElement);
  private readonly error = element("activity-error", HTMLParagraphElement);
  // サーバーが最後に返した希望。切り替えを送れなかったら、ここに戻す。
  private saved = false;

  constructor() {
    this.button.addEventListener("click", () => this.toggle(this.panel.hidden !== false));
    // 町をタップしたら閉じる（丸はそのまま歩く）。
    document.getElementById("game")?.addEventListener("pointerdown", () => this.toggle(false));
    // 町にいる人の一覧を開いたら閉じる。
    document.getElementById("online")?.addEventListener("click", () => this.toggle(false));
    this.optIn.addEventListener("change", () => {
      const optIn = this.optIn.checked;
      void this.ask(() =>
        fetch("/auth/me/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ optIn }),
        }),
      );
    });
  }

  show(): void {
    this.button.hidden = false;
  }

  private toggle(open: boolean): void {
    this.panel.hidden = !open;
    this.button.setAttribute("aria-expanded", String(open));
    if (open) void this.ask(() => fetch("/auth/me/activity"));
  }

  // サーバーに聞き、返ってきた希望を出す。聞けなければ、わけを出し、切り替えはサーバーが最後に返した希望に戻す。
  private async ask(request: () => Promise<Response>): Promise<void> {
    this.optIn.disabled = true;
    this.error.hidden = true;
    const response = await request().catch(() => null);
    const setting = response?.ok ? parseSetting(await response.json().catch(() => null)) : null;
    if (setting === null) {
      this.optIn.checked = this.saved;
      this.error.textContent = response?.status === 401 || response?.status === 404 ? ERRORS[response.status] : ERRORS.other;
      this.error.hidden = false;
      // D1 にいない人は、何度押しても切り替えられない。
      this.optIn.disabled = response?.status === 404;
      return;
    }
    this.saved = setting.optedInAt !== null;
    this.optIn.checked = this.saved;
    this.note.textContent = `オンにすると、GitHub の push・PR のマージ・レビュー（${setting.org} の Organization）を読み、オンにしたあとの分を町の資源にします。`;
    this.optIn.disabled = false;
  }
}

function parseSetting(data: unknown): Setting | null {
  if (!isRecord(data) || typeof data.org !== "string") return null;
  const { optedInAt } = data;
  return optedInAt === null || typeof optedInAt === "number" ? { optedInAt, org: data.org } : null;
}
