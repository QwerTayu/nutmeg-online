import { TOWN_BOUNDS } from "@nutmeg/shared";
import Phaser from "phaser";
import { type ConnectionStatus, TownConnection } from "./connection";
import { TILE_PX, TownScene } from "./town-scene";

const NAME_KEY = "nutmeg-online:name";

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: "つないでいます",
  open: "つながっています",
  closed: "切れました。つなぎ直します",
};

const form = document.getElementById("join");
const input = document.getElementById("name");
const status = document.getElementById("status");
if (!(form instanceof HTMLFormElement) || !(input instanceof HTMLInputElement) || status === null) {
  throw new Error("index.html に #join・#name・#status がない");
}

input.value = localStorage.getItem(NAME_KEY) ?? "";
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = input.value.trim();
  if (name === "") return;
  localStorage.setItem(NAME_KEY, name);
  form.hidden = true;
  const town = new TownConnection(name, (next) => {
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
});
