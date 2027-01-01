import { workshopLot } from "./buildings";
import { type Tile, type Workshop, type MemberId, OUTDOOR, TOWN, TOWN_JSON, type Presence } from "@nutmeg/shared";
import { element } from "./element";
import { mapColors, mapPoint, mapTarget } from "./minimap";
import { avatarHue } from "./online";

function drawMap() {
  const canvas = document.createElement("canvas");
  canvas.width = OUTDOOR.width * 16;
  canvas.height = OUTDOOR.height * 16;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(16, 16);
  mapColors(OUTDOOR, TOWN_JSON.town, TOWN.structures).forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(i % OUTDOOR.width, Math.floor(i / OUTDOOR.width), 1, 1);
  });
  return canvas;
}

function marker(person: Presence, you: boolean, pick: (list: boolean) => void) {
  const dot = document.createElement("button");
  const row = document.createElement("button");
  const name = document.createElement("span");
  const area = document.createElement("span");
  row.append(name, area);
  for (const button of [dot, row]) {
    button.dataset.memberId = person.memberId;
    button.style.setProperty("--color", `hsl(${avatarHue(person.memberId)} 65% 60%)`);
    button.classList.toggle("you", you);
    button.onclick = () => pick(button === row);
  }
  return { dot, row, name, area, point: undefined as ReturnType<typeof mapPoint> };
}

export class Minimap {
  readonly small = element("minimap", HTMLButtonElement);
  private dialog = element("full-map", HTMLDialogElement);
  private chart = element("chart", HTMLDivElement);
  private list = element("map-list", HTMLDivElement);
  private picked = element("map-picked", HTMLDivElement);
  private count = element("map-count", HTMLDivElement);
  private markers = new Map<MemberId, ReturnType<typeof marker>>();
  private selected: MemberId | null = null;

  private town = TOWN;
  private here: ReturnType<typeof mapPoint>;

  constructor(private readonly walk: (tile: Tile) => boolean) {
    this.chart.onclick = event => {
      if (!this.dialog.open || !(event.target instanceof HTMLCanvasElement)) return;
      const rect = event.target.getBoundingClientRect();
      const x = Math.floor((event.clientX - rect.left) * OUTDOOR.width / rect.width);
      const y = Math.floor((event.clientY - rect.top) * OUTDOOR.height / rect.height);
      if (this.walk(mapTarget({ x, y }, this.town))) this.dialog.close();
    };
    this.chart.append(drawMap());
    const labels = new Map<string, [number, number]>([
      ["丘", [4, 1]], ["広場", [36, 42]], ["船着場", [4, 78]],
      ["市場通り", [47, 71]], ["岬", [84, 90]], ["工房通り", [85, 50]],
    ]);
    const label = (name: string, x: number, y: number) => {
      const span = document.createElement("span");
      span.textContent = name;
      span.style.left = x + "%";
      span.style.top = y + "%";
      this.chart.append(span);
    };
    for (const [name, pos] of labels) label(name, ...pos);
    for (const lot of OUTDOOR.lots) {
      if (lot.built) label(lot.name, (lot.x + lot.width / 2) * 100 / OUTDOOR.width, (lot.y + 1) * 100 / OUTDOOR.height);
    }
    this.small.hidden = false;
    this.small.onclick = () => {
      this.picked.before(this.chart);
      this.chart.inert = false;
      this.dialog.showModal();
    };
    element("map-close", HTMLButtonElement).onclick = () => this.dialog.close();
    this.dialog.onclose = () => {
      this.chart.inert = true;
      this.small.after(this.chart);
    };
  }

  workshops(shops: Workshop[], town: typeof TOWN) {
    this.town = town;
    const map = drawMap();
    const ctx = map.getContext("2d")!;
    for (const shop of shops) {
      const lot = workshopLot(shop.plot);
      ctx.fillStyle = shop.color;
      ctx.fillRect(lot.x, lot.y, lot.width, lot.height);
    }
    this.chart.querySelector("canvas")?.replaceWith(map);
  }

  show(members: ReadonlyMap<MemberId, Presence>, you: MemberId | null, now: number) {
    this.here = undefined;
    let changed = false;
    for (const [id, item] of this.markers) {
      if (members.has(id)) continue;
      item.dot.remove();
      item.row.remove();
      this.markers.delete(id);
      if (this.selected === id) this.selected = null;
      changed = true;
    }
    for (const [id, person] of members) {
      let item = this.markers.get(id);
      if (!item) {
        item = marker(person, id === you, list => {
          this.selected = id;
          const point = this.markers.get(id)?.point;
          if (!list || !point?.inside || !this.here || this.here.inside) return;
          if (this.walk(mapTarget(point, this.town, this.here))) this.dialog.close();
        });
        this.markers.set(id, item);
        this.chart.append(item.dot);
        changed = true;
      }
      const { dot, row, name, area } = item;
      const title = person.name + (person.bot ? "（ボット）" : id === you ? "（自分）" : "");
      if (name.textContent !== title) {
        name.textContent = dot.ariaLabel = title;
        changed = true;
      }
      const point = mapPoint(person, now, this.town);
      item.point = point;
      if (id === you) this.here = point;
      dot.style.display = point ? "" : "none";
      if (point) {
        dot.style.left = (point.x + 0.5) * 100 / OUTDOOR.width + "%";
        dot.style.top = (point.y + 0.5) * 100 / OUTDOOR.height + "%";
      }
      const place = point?.area ?? "";
      if (area.textContent !== place) area.textContent = place;
      dot.classList.toggle("picked", this.selected === id);
      row.classList.toggle("picked", this.selected === id);
    }
    if (changed) {
      const rows = [...members.values()].sort((a, b) => Number(b.memberId === you) - Number(a.memberId === you) || a.name.localeCompare(b.name, "ja"));
      this.list.replaceChildren(...rows.map(p => this.markers.get(p.memberId)!.row));
      this.count.textContent = "町にいる人 " + rows.filter(p => !p.bot).length;
    }
    const picked = this.selected && this.markers.get(this.selected);
    const line = picked ? picked.name.textContent + " ・ " + picked.area.textContent :
      this.here?.inside ? "点か名前で場所を確認。建物の中からは歩けません" : "地面か建物の中にいる人の名前を押すと歩きます";
    if (this.picked.textContent !== line) this.picked.textContent = line;
  }
}
