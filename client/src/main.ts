import Phaser from "phaser";
import { type ConnectionStatus, TownConnection } from "./connection";
import { TalkBar } from "./talk-bar";
import { TownScene } from "./town-scene";

// 段階 0 の画面が保存していた、ブラウザで作った仮の ID と、打った名前。ログインに替えたので、開いたときに消す。
const OLD_KEYS = ["nutmeg-online:id", "nutmeg-online:name"];

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: "つないでいます",
  open: "つながっています",
  closed: "切れました。つなぎ直します",
  replaced: "ほかの画面で開いています",
  loggedOut: "ログインが切れました",
};

const login = document.getElementById("login");
const status = document.getElementById("status");
const logout = document.getElementById("logout");
if (login === null || status === null || logout === null) throw new Error("index.html に #login・#status・#logout がない");

const enter = (): void => {
  logout.hidden = false;
  const talk = new TalkBar((message) => town.send(message));
  talk.show();
  const town = new TownConnection((next) => {
    status.textContent = STATUS_TEXT[next];
    status.dataset.status = next;
    talk.setOpen(next === "open");
    // 読み直すと、下の /auth/me が 401 になり、「GitHub でログイン」のボタンだけが出る。
    if (next === "loggedOut") location.reload();
  });
  new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    backgroundColor: "#1d2230",
    // 画面いっぱいに描き、カメラで自分の丸のまわりを寄せて見せる（client/src/town-scene.ts）。
    scale: { mode: Phaser.Scale.RESIZE },
    scene: new TownScene(town),
  });
};

logout.addEventListener("click", async () => {
  await fetch("/auth/logout", { method: "POST" });
  location.reload();
});

for (const key of OLD_KEYS) localStorage.removeItem(key);

// 画面を消して戻ると、ページが読み直されることがある（開発中の Vite、iOS が裏のページを捨てるとき）。
// ログインの Cookie が残っていれば、そのまま町に入る。
const me = await fetch("/auth/me").catch(() => null);
if (me?.ok) enter();
else if (me?.status === 401) login.hidden = false;
else status.textContent = "サーバーにつながりません。読み直してください";
