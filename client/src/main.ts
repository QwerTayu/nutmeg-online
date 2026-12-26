import { bindSpeechSettings } from "./speech";
import { roleHex } from "@nutmeg/shared";
import Phaser from "phaser";
import { type ConnectionStatus, TownConnection } from "./connection";
import { element } from "./element";
import { Menu, welcome } from "./menu";
import { onlineRows } from "./online";
import { OnlineBar } from "./online-bar";
import { deviceRatio } from "./scale";
import { TalkBar } from "./talk-bar";
import { Toast } from "./toast";
import { TownScene } from "./town-scene";
import { arrivalNews } from "./voyage";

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

const enter = async (): Promise<void> => {
  // URL に ?town3d=1 を付けたときだけ、町を three.js の 3D で描く（段階 24 の途中。PLAN.md）。three.js は、そのときだけ読み込む。
  // 描けるか（WebGL を作れるか）は、町につなぐ前に確かめる。描けない端末では、今の町の画面で開き、わけを出す（下の toast）。
  const wants3d = new URLSearchParams(location.search).get("town3d") === "1";
  const view3d = wants3d ? await import("./town3d") : undefined;
  const renderer = view3d?.makeRenderer() ?? null;
  new Menu().show();
  const online = new OnlineBar(() => town.send({ t: "history" }));
  const toast = new Toast();
  const talk = new TalkBar((message) => town.send(message));
  talk.show();
  const town = new TownConnection({
    onStatus: (next) => {
      status.textContent = next === "open" ? "" : STATUS_TEXT[next];
      status.setAttribute("aria-label", STATUS_TEXT[next]);
      status.dataset.status = next;
      if (next === "open") online.fit();
      talk.setOpen(next === "open");
      // 読み直すと、下の /auth/me が 401 になり、「GitHub でログイン」のボタンだけが出る。
      if (next === "loggedOut") location.reload();
    },
    onHeadline: (news) => toast.show(news.text),
    onHistory: (visitors) => online.showHistory(visitors, town.you),
  });
  // 町にいる人の一覧は、町を描くたびに作り直す。歩いている人の区画は、メッセージが来なくても時刻とともに変わる。
  online.show([]);
  const showOnline = (): void => {
    const rows = onlineRows(town.members.values(), town.you, town.serverNow(), town.layout);
    online.show(rows, town.voice?.speakers);
  };
  // 町を描くたびに呼ぶ。
  const onFrame = (): void => {
    showOnline();
    const arrived = town.harbor.takeArrived(town.serverNow(), town.members, town.you);
    if (arrived.length > 0) toast.show(arrivalNews(arrived));
  };
  const parent = element("game", HTMLDivElement);
  if (view3d !== undefined && renderer !== null) {
    new view3d.Town3D(parent, renderer, town, onFrame);
    return;
  }
  // 画面いっぱいに描き、カメラで自分の丸のまわりを寄せて見せる（client/src/town-scene.ts）。
  // canvas の大きさは Phaser に任せず、ここで決める（Phaser の RESIZE は、中の細かさを CSS px のままにするため）。
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: roleHex("surface-well"),
    scale: { mode: Phaser.Scale.NONE },
    scene: new TownScene(town),
  });
  game.events.on(Phaser.Core.Events.POST_STEP, onFrame);
  const fit = (): void => fitCanvas(game, parent);
  fit();
  window.addEventListener("resize", fit);
  if (wants3d) toast.show("この端末では WebGL を使えないため、3D の町を描けません。今の町の画面で開きました");
};

// canvas を parent いっぱいの CSS の大きさにし、中は端末の解像度（CSS px の deviceRatio 倍）で描く。
// 画面の大きさが変わるたび（向きを変えたとき、ほかの画面に窓を移したとき）に呼ぶ。シーンは Phaser の resize で知る。
function fitCanvas(game: Phaser.Game, parent: HTMLElement): void {
  const ratio = deviceRatio();
  const width = parent.clientWidth;
  const height = parent.clientHeight;
  game.scale.resize(Math.round(width * ratio), Math.round(height * ratio));
  game.canvas.style.width = `${width}px`;
  game.canvas.style.height = `${height}px`;
  // タップした点を canvas の px に直す倍率を、新しい CSS の大きさで測り直す。
  game.scale.refresh();
}

logout.addEventListener("click", async () => {
  await fetch("/auth/logout", { method: "POST" });
  location.reload();
});

for (const key of OLD_KEYS) localStorage.removeItem(key);
bindSpeechSettings();

// 画面を消して戻ると、ページが読み直されることがある（開発中の Vite、iOS が裏のページを捨てるとき）。
// ログインの Cookie が残っていれば、そのまま町に入る。
const me = await fetch("/auth/me").catch(() => null);
if (me?.ok) {
  try {
    const profile = await me.json();
    element("my-name", HTMLElement).textContent = profile.name;
    element("my-login", HTMLElement).textContent = "@" + profile.login;
    await welcome();
    await enter();
  } catch {
    element("startup-error", HTMLElement).textContent = "設定を読み込めません。読み直してください";
  }
}
else if (me?.status === 401) {
  const info = await me.json().catch(() => null);
  if (typeof info?.org === "string") element("membership", HTMLElement).textContent = info.org + " のメンバーだけが入れます";
  login.hidden = false;
}
else element("startup-error", HTMLElement).textContent = "サーバーにつながりません。読み直してください";
