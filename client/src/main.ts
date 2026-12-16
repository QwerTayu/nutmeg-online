import { TOWN_BOUNDS } from "@nutmeg/shared";
import Phaser from "phaser";
import { type ConnectionStatus, TownConnection } from "./connection";
import { savedMemberId } from "./member-id";
import { TILE_PX, TownScene } from "./town-scene";

const NAME_KEY = "nutmeg-online:name";

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: "つないでいます",
  open: "つながっています",
  closed: "切れました。つなぎ直します",
  replaced: "ほかの画面で開いています",
};

const form = document.getElementById("join");
const input = document.getElementById("name");
const status = document.getElementById("status");
const rename = document.getElementById("rename");
if (!(form instanceof HTMLFormElement) || !(input instanceof HTMLInputElement) || status === null || rename === null) {
  throw new Error("index.html に #join・#name・#status・#rename がない");
}

const enter = (name: string): void => {
  form.hidden = true;
  rename.hidden = false;
  const town = new TownConnection({ id: savedMemberId(localStorage), name }, (next) => {
    status.textContent = STATUS_TEXT[next];
    status.dataset.status = next;
  });
  new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    width: TOWN_BOUNDS.width * TILE_PX,
    height: TOWN_BOUNDS.height * TILE_PX,
    backgroundColor: "#2b3245",
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: new TownScene(town),
  });
};

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = input.value.trim();
  if (name === "") return;
  localStorage.setItem(NAME_KEY, name);
  enter(name);
});

rename.addEventListener("click", () => {
  localStorage.removeItem(NAME_KEY);
  location.reload();
});

// 画面を消して戻ると、ページが読み直されることがある（開発中の Vite、iOS が裏のページを捨てるとき）。名前があれば、そのまま入る。
const savedName = localStorage.getItem(NAME_KEY);
if (savedName) enter(savedName);
else form.hidden = false;
