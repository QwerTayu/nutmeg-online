import { type LookCode, type MemberId, parseLook } from "@nutmeg/shared";
import { cameBefore, chooseFlat, choseFlat, rememberVisit } from "./came-before";
import { bindSpeechSettings } from "./speech";
import { type ConnectionStatus, TownConnection } from "./connection";
import { watchKeyboard } from "./keyboard";
import { askMe } from "./me";
import { element } from "./element";
import { PROGRESS } from "./loading";
import { Menu, welcome } from "./menu";
import { onlineRows } from "./online";
import { OnlineBar } from "./online-bar";
import { TalkBar } from "./talk-bar";
import { Toast } from "./toast";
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

watchKeyboard();

const login = document.getElementById("login");
const status = document.getElementById("status");
const logout = document.getElementById("logout");
if (login === null || status === null || logout === null) throw new Error("index.html に #login・#status・#logout がない");

// 町は three.js の 3D で描く。WebGL を作れない端末と、メニューで 2D を選んだ端末、URL に ?town3d=0 を付けたときは、Phaser の 2D の町を出す（段階 24。PLAN.md）。
// three.js と Phaser は、使う方だけを、町につなぐ前に読み込む。
const asked = new URLSearchParams(location.search).get("town3d");
const wants3d = asked === "1" || (asked !== "0" && !choseFlat());
// 2D の町で開くのに、前に 3D の町に入った印が残っていると、船の画面が出ている（client/loading/screen.js）。開けて、次からは出さない。
if (!wants3d) {
  rememberVisit(false);
  window.loading.end();
}
// 3D のファイルを読み込み、続けて Worker に、地面と海岸線を作らせ始める。
const load3d = () =>
  import("./town3d").then((view3d) => ({ view3d, ground: view3d.groundwork() })).catch((error: unknown) => void console.error(error));
// 前に 3D の町に入った端末では、下の /auth/me の返事を待つ間に読み始める。ほかの端末では、ログインしていると分かってから読む。
let loading3d = wants3d && cameBefore() ? load3d() : undefined;

// メニューに、もう片方の町で開き直すボタンを出す。
function offerOther(in3d: boolean): void {
  const button = element("other-town", HTMLButtonElement);
  button.textContent = in3d ? "2D の町で開く" : "3D の町で開く";
  button.hidden = false;
  button.addEventListener("click", () => {
    chooseFlat(in3d);
    if (in3d) rememberVisit(false);
    location.replace("/");
  });
}

// 保存してある姿。選んでいなければ null、読めなければ undefined。初めての甲板は null のときだけ出し、読めなければ町に入れる。
async function savedLook(): Promise<LookCode | null | undefined> {
  try {
    const response = await fetch("/auth/me/look", { signal: AbortSignal.timeout(5000) });
    return response.ok ? parseLook((await response.json())?.look) : undefined;
  } catch {
    return undefined;
  }
}

const enter = async (profile: { memberId: MemberId; name: string }, first: Promise<boolean>): Promise<void> => {
  // 読み込めなかったら、もう 1 回だけ試す。それでもだめなら、入れなくするのではなく、2D の町を出す。
  const loaded = (await loading3d) ?? (wants3d ? await load3d() : undefined);
  window.loading.set(PROGRESS.loaded);
  const renderer = loaded?.view3d.makeRenderer() ?? null;
  if (wants3d) rememberVisit(renderer !== null);
  if (renderer && await first) {
    try {
      const { create } = await import("./creator3d/creator");
      await create(profile, true);
    } catch (error) {
      console.error(error);
    }
  }
  const flat = renderer === null ? await import("./flat-game") : undefined;
  // 3D の町を描けなかった端末には、切り替えを出さない。
  if (renderer !== null || !wants3d) offerOther(wants3d);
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
      if (next === "open") window.loading.set(PROGRESS.entered);
      // ほかの画面で開いていると、町は描かれない。状態の文が見えるように、船の画面を開ける。
      if (next === "replaced") window.loading.end();
      // 読み直すと、下の /auth/me が 401 になり、「GitHub でログイン」のボタンだけが出る。
      if (next === "loggedOut") {
        rememberVisit(false);
        location.reload();
      }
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
  if (loaded !== undefined && renderer !== null) {
    try {
      const view = new loaded.view3d.Town3D(parent, renderer, town, onFrame, loaded.ground, window.loading);
      const change = element("change-look", HTMLButtonElement);
      change.hidden = false;
      change.onclick = async () => {
        change.disabled = true;
        try {
          // 町の中の自分は、つなぎ直している間はいない。違う姿から始めて上書きしないよう、保存した姿を読む。
          const [{ create }, look] = await Promise.all([import("./creator3d/creator"), savedLook()]);
          if (look === undefined) throw new Error("姿を読めない");
          // 読み込みを待つ間は町を止めない。止めて待つと、止まって見える町を押して歩けてしまう。
          view.pauseForLook(true);
          await create(profile, false, look ?? undefined);
        } catch (error) {
          console.error(error);
          toast.show("姿を選ぶ画面を開けませんでした");
        } finally {
          view.pauseForLook(false);
          change.disabled = false;
          element("menu-button", HTMLButtonElement).focus({ preventScroll: true });
        }
      };
    } catch (error) {
      // 組み立ての途中で失敗すると、作りかけの画面が残る。読み直して、2D の町の画面で開く。
      console.error(error);
      rememberVisit(false);
      location.replace("/?town3d=0");
    }
    return;
  }
  flat?.startFlatGame(parent, town, () => {
    onFrame();
    if (town.you !== null) window.loading.end();
  });
  if (wants3d && loaded === undefined) toast.show("3D の町を読み込めなかったので、2D の町の画面で開きました。読み直すと、もう一度試します");
  else if (wants3d) toast.show("この端末では WebGL を使えないため、3D の町を描けません。2D の町の画面で開きました");
};

logout.addEventListener("click", async () => {
  await fetch("/auth/logout", { method: "POST" });
  rememberVisit(false);
  location.reload();
});

for (const key of OLD_KEYS) localStorage.removeItem(key);
bindSpeechSettings();

// 画面を消して戻ると、ページが読み直されることがある（開発中の Vite、iOS が裏のページを捨てるとき）。
// ログインの Cookie が残っていれば、そのまま町に入る。
const me = await askMe();
if (me?.ok) {
  if (wants3d) loading3d ??= load3d();
  const first = wants3d ? savedLook().then(look => look === null) : Promise.resolve(false);
  window.loading.set(PROGRESS.loggedIn);
  try {
    const profile = await me.json();
    element("my-name", HTMLElement).textContent = profile.name;
    element("my-login", HTMLElement).textContent = "@" + profile.login;
    await welcome();
    if (wants3d) window.loading.show();
    await enter(profile, first);
  } catch {
    window.loading.end();
    element("startup-error", HTMLElement).textContent = "設定を読み込めません。読み直してください";
  }
}
else if (me?.status === 401) {
  rememberVisit(false);
  window.loading.end();
  const info = await me.json().catch(() => null);
  if (typeof info?.org === "string") element("membership", HTMLElement).textContent = info.org + " のメンバーだけが入れます";
  login.hidden = false;
}
else {
  window.loading.end();
  element("startup-error", HTMLElement).textContent = "サーバーにつながりません。読み直してください";
}
