import { drawBelfry } from "./belfry";
import { drawLibrary } from "./library";
import type { TownScreen } from "./town-screen";
import { drawMarket } from "./market";
import { drawArena } from "./arena";
import { drawTavern } from "./tavern";
import { avatarIcon } from "./avatar";
import { loadPicture, picture } from "./lookout3d/picture";
import { upstairs } from "./lookout3d/controls";
import { listenForWalk, keyPath, tapPath } from "./keys";
import {
  type Lot,
  type MapId,
  type MemberId,
  OUTDOOR,
  roleHex,
  roleNumber,
  routePoint,
  walkEndsAt,
  type Placed,
  type Point,
  type Presence,
  STAMP_IDS,
  TOWN, workshopId,
  TOWN_JSON,
  type Tile,
  type TileRect,
  type TownMap,
  mapOf,
  positionAt,
  regionAt,
  settle,
  tileAhead,
  walk,
} from "@nutmeg/shared";
import Phaser from "phaser";
import tilesUrl from "../../assets/tiles/placeholder.png";
import type { TownConnection } from "./connection";
import { coveredByBars, coveredByMinimap, framing } from "./framing";
import { mapOrigins, tapTarget } from "./maps";
import { avatarHue } from "./online";
import { drawRooms, drawWorkshop, workshopLot } from "./buildings";
import { Minimap } from "./minimap-view";
import { type Arrival, arrivalAt } from "./ship";
import { BellTower, type Box, NewsMonitor } from "./plaza-view";
import { TILE_CSS_PX, TILE_PX, canvasPxPerTownPx } from "./scale";
import { type TalkColumn, stackTalk } from "./stack";
import { stampTextureKey, stampUrl } from "./stamps";
import { type Extent, STAMP_PX, SpeechBubble, StampMark } from "./talk-view";

// 吹き出しとスタンプの間と、上に積んだ列どうしの間（町の px）。
const STAMP_GAP = 1;
const TALK_GAP = 2;
// 扉をくぐって、ほかのマップに移ったときに、画面を暗いところから明るくする時間。
const ENTER_FADE_MS = 300;
const SITE_LINE = 0xf3e3c3;
const POST = 0x6b4a2b;
const SIGN = 0x8a5a2b;
const RING_PX = 1.5;

type Avatar = {
  readonly body: Phaser.GameObjects.Arc;
  icon?: Phaser.GameObjects.Image;
  readonly mic: Phaser.GameObjects.Arc;
  readonly label: Phaser.GameObjects.Text;
  readonly bubble: SpeechBubble;
  readonly stamp: StampMark;
};

// 頭の上に吹き出しかスタンプを出している人。column は、吹き出しとスタンプを積んだ列。
type Talking = { readonly avatar: Avatar; readonly x: number; readonly column: TalkColumn; readonly bubble: boolean; readonly stamp: boolean };

export class TownScene extends Phaser.Scene {
  private top: ReturnType<typeof picture> | undefined;
  private readonly town: TownConnection;
  private readonly minimap = new Minimap(tile => {
    if (this.me(this.town.serverNow())?.map !== OUTDOOR.id) return false;
    this.walkTo(tile);
    return true;
  });
  private readonly avatars = new Map<MemberId, Avatar>();
  // マップごとの、1 枚の絵の上の左上（町の px）。
  private origins = mapOrigins(TOWN);
  // 自分がいるマップ。カメラは、このマップの中だけを映す。
  private here: TownMap = OUTDOOR;
  // 船で着くところを見せている間の、船の絵と、今の船と自分の丸。
  private ship: Phaser.GameObjects.Container | undefined;
  private shipStartedAt: number | null = null;
  private arrival: Arrival | null = null;
  private sites: Phaser.GameObjects.GameObject[] = [];
  private rooms: Phaser.GameObjects.GameObject[] = [];
  private shops: ReturnType<typeof drawWorkshop>[] = [];
  private drawnShops?: typeof this.town.workshops;
  private tower: BellTower | undefined;
  private monitor: NewsMonitor | undefined;
  // モニターの文を指でなぞって送っている間の、その指と、前に動いたときの y（canvas の px）。
  private monitorDrag: { readonly pointerId: number; readonly y: number } | null = null;
  // カメラの真ん中を、自分の丸からどれだけずらすか（frame が決める）。
  private followOffsetY = 0;

  constructor(town: TownConnection) {
    super("town");
    this.town = town;
  }

  preload(): void {
    this.load.image("tiles", tilesUrl);
    for (const [id, json] of Object.entries(TOWN_JSON)) this.load.tilemapTiledJSON(id, json);
    // 端末の解像度でぼやけない大きさにして読み込む。
    const stampPx = Math.ceil(STAMP_PX * canvasPxPerTownPx());
    for (const id of STAMP_IDS) this.load.svg(stampTextureKey(id), stampUrl(id), { width: stampPx, height: stampPx });
  }

  create(): void {
    const keys = listenForWalk(step => this.walkByKey(step), event => {
      const x = this.scale.transformX(event.pageX);
      const y = this.scale.transformY(event.pageY);
      return !!this.monitor?.holds(this.cameras.main.getWorldPoint(x, y));
    }, () => !!this.top);
    const stop = () => {
      keys.stop();
      this.top?.dispose();
      this.top = undefined;
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, stop);
    this.events.once(Phaser.Scenes.Events.DESTROY, stop);
    // タイルを拡大するので、となりのタイルの色がにじまないように、近いピクセルをそのまま使う。
    this.textures.get("tiles").setFilter(Phaser.Textures.FilterMode.NEAREST);
    for (const map of TOWN.maps.values()) this.drawMap(map);

    // 鐘楼とモニターは、地図の structures の四角に描く。四角の中のマスは歩けない。
    this.tower = new BellTower(this, this.boxOf(OUTDOOR, TOWN.structures.tower));
    this.monitor = new NewsMonitor(this, this.boxOf(OUTDOOR, TOWN.structures.monitor));
    this.ship = this.drawShip();

    this.frame();
    this.scale.on(Phaser.Scale.Events.RESIZE, () => this.frame());

    // モニターの上で押したら、歩かずに、指（マウス）を離すまで縦の動きでモニターの文を送る。ほかのところなら、そのマスまで歩く。
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (this.top) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      if (this.monitor?.holds(world)) {
        this.monitorDrag = { pointerId: pointer.id, y: pointer.y };
        return;
      }
      if (pointer.wasTouch) return;
      const origin = this.originOf(this.here.id);
      this.walkTo({ x: Math.floor((world.x - origin.x) / TILE_PX), y: Math.floor((world.y - origin.y) / TILE_PX) });
    });
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      const drag = this.monitorDrag;
      if (drag?.pointerId !== pointer.id) return;
      // 指を上に動かすと、文が上に流れ、古い速報が下から出てくる。pointer.y は canvas の px なので、カメラの倍率で町の px に直す。
      this.monitor?.scrollBy((drag.y - pointer.y) / this.cameras.main.zoom);
      this.monitorDrag = { ...drag, y: pointer.y };
    });
    const endDrag = (pointer: Phaser.Input.Pointer) => {
      if (this.monitorDrag?.pointerId === pointer.id) this.monitorDrag = null;
    };
    this.input.on("pointerup", endDrag);
    this.input.on("pointerupoutside", endDrag);
    // ホイールの量は CSS px。
    this.input.on("wheel", (pointer: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
      if (this.monitor?.holds(this.cameras.main.getWorldPoint(pointer.x, pointer.y))) this.monitor.scrollBy(dy / (TILE_CSS_PX / TILE_PX));
    });

    // 確かめるスクリプト（scripts/check-*.ts）が、マスを画面のどこでタップすればよいか、丸の頭の上に何が出ているか、
    // 自分がどのマップのどの区画にいるかを読む。開発中だけ置く。
    if (import.meta.env.DEV) {
      // 自分のいるマップのマスの真ん中が、ページのどこ（CSS px）に描かれているか。
      const tileOnScreen = (tile: Tile): Point => {
        const origin = this.originOf(this.here.id);
        return worldOnScreen({ x: origin.x + (tile.x + 0.5) * TILE_PX, y: origin.y + (tile.y + 0.5) * TILE_PX });
      };

      // 町の上の点が、ページのどこ（CSS px）に描かれているか。カメラは画面の真ん中を中心に拡大する。
      const worldOnScreen = (point: Point): Point => {
        const camera = this.cameras.main;
        const canvas = this.game.canvas.getBoundingClientRect();
        const cssPerPx = canvas.width / this.scale.width;
        const onCamera = (world: number, scroll: number, size: number) => size / 2 + (world - scroll - size / 2) * camera.zoom;
        return {
          x: canvas.left + onCamera(point.x, camera.scrollX, camera.width) * cssPerPx,
          y: canvas.top + onCamera(point.y, camera.scrollY, camera.height) * cssPerPx,
        };
      };

      // 町の上の四角が、ページのどこ（CSS px）に描かれているか。
      const boxOnScreen = (box: Box): Box => {
        const topLeft = worldOnScreen({ x: box.left, y: box.top });
        const bottomRight = worldOnScreen({ x: box.right, y: box.bottom });
        return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
      };

      // 鐘楼の札と棒、モニターの文と、それぞれのページの上の四角（CSS px）。広場は屋外にあるので、建物の中にいる間は null。
      const plazaOnScreen = () => {
        const tower = this.tower?.drawn();
        const monitor = this.monitor?.drawn();
        if (this.here.id !== OUTDOOR.id || monitor === undefined || tower === undefined) return null;
        return {
          facility: tower && { label: tower.label, bar: tower.bar, ...boxOnScreen(tower.box) },
          monitor: { text: monitor.text, scroll: monitor.scroll, ...boxOnScreen(monitor.box) },
        };
      };

      // 描いている丸と、その頭の上に今見えている吹き出しとスタンプの、ページの上の位置（CSS px）。ほかのマップにいる人は入らない。
      const avatarsOnScreen = () => {
        return [...this.avatars]
          .filter(([, { body }]) => body.visible)
          .map(([memberId, { body, icon, label, mic, bubble, stamp }]) => {
            const center = worldOnScreen(body);
            const bubbleDrawn = bubble.drawn();
            const stampDrawn = stamp.drawn();
            return {
              memberId,
              name: label.text,
              mic: mic.visible ? mic.fillColor : null,
              body: center,
              headX: center.x,
              hasIcon: !!icon?.visible,
              radius: center.y - worldOnScreen({ x: body.x, y: body.y - body.radius }).y,
              bubble: bubbleDrawn && {
                text: bubbleDrawn.text,
                ...worldOnScreen(bubbleDrawn),
                top: worldOnScreen({ x: bubbleDrawn.x, y: bubbleDrawn.top }).y,
                left: worldOnScreen({ x: bubbleDrawn.left, y: bubbleDrawn.y }).x,
                right: worldOnScreen({ x: bubbleDrawn.right, y: bubbleDrawn.y }).x,
              },
              stamp: stampDrawn && {
                stampId: stampDrawn.stampId,
                emoji: stampDrawn.emoji,
                hasImage: stampDrawn.hasImage,
                ...worldOnScreen(stampDrawn),
              },
            };
          });
      };

      // 船で着くところを見せている間の、船のページの上の位置（CSS px）と、降り終えたか。見せていなければ null。
      const arrivalOnScreen = () => {
        if (this.arrival?.ship == null || this.ship === undefined) return null;
        return { ship: worldOnScreen(this.ship), landed: this.arrival.landed };
      };

      // 自分がいるマップと、丸が描かれているマスの区画の名前と BGM の名前。
      const whereAmI = () => {
        const now = this.town.serverNow();
        const me = this.me(now);
        if (me === undefined) return null;
        const { x, y } = positionAt(me.motion, now);
        const tile = { x: Math.round(x), y: Math.round(y) };
        const region = regionAt(mapOf(this.town.layout, me.map), tile);
        return { map: me.map, tile, area: region.name, bgm: region.bgm };
      };
      const workshopSigns: TownScreen["workshopSigns"] = () => this.shops.map(s => [s.label.text, s.stage]);
      Object.assign(window, { workshopSigns, avatarsOnScreen, plazaOnScreen } satisfies TownScreen, { tileOnScreen, whereAmI, arrivalOnScreen, lookoutYaw: () => this.top?.yaw() });
    }
  }

  override update(_time: number, delta: number): void {
    if (this.continueAt && this.town.serverNow() >= this.continueAt.time) this.walkByKey(this.continueAt.step);
    if (this.drawnShops !== this.town.workshops) {
      this.drawnShops = this.town.workshops;
      for (const { house, label } of this.shops) {
        house.destroy();
        label.destroy();
      }
      for (const item of this.sites) item.destroy();
      this.sites = mapOf(this.town.layout, OUTDOOR.id).lots
        .filter(lot => !lot.built && lot.name.startsWith("工房 "))
        .flatMap(lot => this.drawSite(this.boxOf(OUTDOOR, lot), "工房"));
      this.shops = this.drawnShops.map(shop => drawWorkshop(this, this.boxOf(OUTDOOR, workshopLot(shop.plot)), shop));
      this.origins = mapOrigins(this.town.layout);
      for (const item of this.rooms) item.destroy();
      this.rooms = this.drawnShops.flatMap(shop => {
        const { x, y } = this.originOf(workshopId(shop.plot));
        return drawRooms(this, x, y, shop);
      });
      this.minimap.workshops(this.drawnShops, this.town.layout);
      const here = this.town.layout.maps.get(this.here.id);
      if (here === undefined) this.enter(mapOf(this.town.layout, OUTDOOR.id));
      else {
        this.here = here;
        this.frame();
      }
    }
    this.tower?.show(this.town.facility);
    this.monitor?.show(this.town.news);
    for (const [memberId, avatar] of this.avatars) {
      if (this.town.members.has(memberId)) continue;
      avatar.body.destroy();
      avatar.icon?.destroy();
      avatar.label.destroy();
      avatar.mic.destroy();
      avatar.bubble.destroy();
      avatar.stamp.destroy();
      this.avatars.delete(memberId);
    }
    const now = this.town.serverNow();
    const me = this.me(now);
    if (me !== undefined && me.map !== this.here.id) this.enter(mapOf(this.town.layout, me.map));
    if (import.meta.env.DEV) Object.assign(window, { drawnAt: now });
    this.sail(me, now);
    this.minimap.show(this.town.members, this.town.you, now);
    const origin = this.originOf(this.here.id);
    if (this.here.id === "belfry") loadPicture();
    if (this.top) {
      this.top.frame(delta);
      this.top.talk(upstairs(this.town, now), this.town, now);
    }
    const view = this.cameras.main.worldView;
    // 名前の札の上に吹き出しを、その上にスタンプを出す。吹き出しがなければ、スタンプは札のすぐ上。
    // 1 人の吹き出しとスタンプを 1 つの列にし、近くの人の列と重なれば、あとから出た列を上に積む。
    // 自分と違うマップにいる人（建物の中と外）は描かない。
    const talking: Talking[] = [];
    for (const presence of this.town.members.values()) {
      const { memberId } = presence;
      const avatar = this.avatars.get(memberId) ?? this.addAvatar(presence);
      const placed = settle(this.town.layout, presence, now);
      const shown = !this.top && placed.map === this.here.id;
      avatar.body.setVisible(shown);
      avatar.icon?.setVisible(shown);
      avatar.label.setVisible(shown);
      avatar.mic.setVisible(shown && !!this.town.voice && !presence.bot);
      if (!shown) {
        avatar.bubble.prepare(undefined, 0, now, view);
        avatar.stamp.prepare(undefined, 0, now);
        continue;
      }
      const { x, y } = (memberId === this.town.you ? this.arrival?.you : null) ?? positionAt(placed.motion, now);
      const centerX = origin.x + (x + 0.5) * TILE_PX;
      avatar.body.setPosition(centerX, origin.y + (y + 0.5) * TILE_PX);
      avatar.icon?.setPosition(avatar.body.x, avatar.body.y);
      // 名前は、同じ人がつなぎ直すと（joined・snapshot）変わることがある。setText は、同じ文なら描き直さない。
      avatar.label.setText(presence.name).setPosition(centerX, origin.y + y * TILE_PX - 2);
      const on = this.town.voice?.speakers.some(s => s.memberId === memberId);
      avatar.mic.setPosition(avatar.label.getLeftCenter().x - 6, avatar.label.getCenter().y).setFillStyle(roleNumber(on ? "positive" : "danger"));
      const bubble = avatar.bubble.prepare(this.town.said.get(memberId), centerX, now, view);
      const stamp = avatar.stamp.prepare(this.town.stamped.get(memberId), centerX, now);
      const extents = [bubble, stamp].filter((extent): extent is Extent => extent !== null);
      if (extents.length === 0) continue;
      const column: TalkColumn = {
        id: memberId,
        at: Math.min(...extents.map((extent) => extent.at)),
        left: Math.min(...extents.map((extent) => extent.left)),
        right: Math.max(...extents.map((extent) => extent.right)),
        bottom: avatar.label.y - avatar.label.height - 1,
        height: (bubble?.height ?? 0) + (stamp === null ? 0 : stamp.height + STAMP_GAP),
      };
      talking.push({ avatar, x: centerX, column, bubble: bubble !== null, stamp: stamp !== null });
    }
    const columns = talking.map(t => t.column);
    if (columns.length) {
      // 地図を先に置いた列として扱い、重なる吹き出しをその上に積む。
      const rect = this.minimap.small.getBoundingClientRect();
      const scale = view.width / this.game.canvas.getBoundingClientRect().width;
      columns.push({
        id: "minimap", at: -Infinity, left: view.x + rect.left * scale, right: view.x + rect.right * scale,
        bottom: view.y + rect.bottom * scale, height: rect.height * scale,
      });
    }
    const lifts = stackTalk(columns, TALK_GAP);
    for (const { avatar, x, column, bubble, stamp } of talking) {
      const lift = lifts.get(column.id) ?? 0;
      const top = bubble ? avatar.bubble.place(x, column.bottom, lift) : column.bottom - lift;
      if (stamp) avatar.stamp.place(x, top - STAMP_GAP);
    }
  }

  // 自分の、今いるマップと motion。扉まで歩き終えていれば、扉の向こう。いた建物がなくなって、外に出た知らせを待つ間は undefined。
  private me(now: number): Placed | undefined {
    const you = this.town.you === null ? undefined : this.town.members.get(this.town.you);
    const me = you && settle(this.town.layout, you, now);
    return me && this.town.layout.maps.has(me.map) ? me : undefined;
  }

  // 船で着いたときは、船が海から入り江に入って泊まり、自分の丸が船着場に降りるまでを見せる。丸は船の上に描き、カメラも船を追う。
  private sail(me: Placed | undefined, now: number): void {
    if (this.town.takeArrivalByShip()) this.shipStartedAt = Date.now();
    if (this.shipStartedAt === null || me === undefined || this.ship === undefined) return;
    const arrival = arrivalAt(Date.now() - this.shipStartedAt, TOWN.berth, tileAhead(me.motion, now), OUTDOOR.height);
    this.arrival = arrival.ship === null ? null : arrival;
    if (this.arrival === null) this.shipStartedAt = null;
    const origin = this.originOf(OUTDOOR.id);
    this.ship.setVisible(arrival.ship !== null);
    if (arrival.ship !== null) {
      this.ship.setPosition(origin.x + (arrival.ship.at.x + 0.5) * TILE_PX, origin.y + (arrival.ship.at.y + 0.5) * TILE_PX).setAlpha(arrival.ship.alpha);
    }
  }

  // 仮の船。上から見た帆船で、舳先を上（入り江の奥）に向ける。大きさは、船が泊まる四角に合わせる。
  private drawShip(): Phaser.GameObjects.Container {
    const half = (TOWN.berth.width * TILE_PX) / 2;
    const length = TOWN.berth.height * TILE_PX;
    const bow = -length / 2;
    const stern = length / 2;
    const hull = this.add
      .graphics()
      .fillStyle(0x5a3a22)
      .fillPoints([
        { x: 0, y: bow },
        { x: half, y: bow + length * 0.3 },
        { x: half, y: stern - 4 },
        { x: half - 6, y: stern },
        { x: -half + 6, y: stern },
        { x: -half, y: stern - 4 },
        { x: -half, y: bow + length * 0.3 },
      ], true)
      .fillStyle(0x9a6a40)
      .fillPoints([
        { x: 0, y: bow + 8 },
        { x: half - 5, y: bow + length * 0.32 },
        { x: half - 5, y: stern - 6 },
        { x: -half + 5, y: stern - 6 },
        { x: -half + 5, y: bow + length * 0.32 },
      ], true);
    const sails = this.add
      .graphics()
      .fillStyle(0xf4efe2)
      .fillRoundedRect(-half - 8, bow + length * 0.18, half * 2 + 16, 10, 3)
      .fillRoundedRect(-half - 2, bow + length * 0.76, half * 2 + 4, 9, 3)
      .fillStyle(0x3a2418)
      .fillCircle(0, bow + length * 0.18 + 5, 3)
      .fillCircle(0, bow + length * 0.76 + 4.5, 3);
    return this.add.container(0, 0, [hull, sails]).setDepth(0.8).setVisible(false);
  }

  // 扉をくぐって、ほかのマップに移った。カメラをそのマップに合わせ、暗いところから明るくする。
  private enter(map: TownMap): void {
    this.top?.dispose();
    this.top = undefined;
    this.here = map;
    this.frame();
    if (map.id === "belfry-top") {
      this.monitorDrag = null;
      this.continueAt = undefined;
      this.top = picture(this.game.canvas.parentElement!, () => this.walkTo({ x: 0, y: 1 }));
      return;
    }
    const { red, green, blue } = Phaser.Display.Color.ValueToColor(roleHex("surface-well"));
    this.cameras.main.fadeIn(ENTER_FADE_MS, red, green, blue);
  }

  // マップを 1 枚描く。地面のタイルと、区画の名前と、建物の区画（建っていれば建物の名前、まだなら建設予定地の囲いと札）。
  private drawMap(map: TownMap): void {
    const origin = this.originOf(map.id);
    const tilemap = this.make.tilemap({ key: map.id });
    const tileset = tilemap.addTilesetImage("placeholder", "tiles");
    if (tileset === null) throw new Error(`町の地図 ${map.id} に、タイルセット placeholder がない`);
    tilemap.createLayer("ground", tileset, origin.x, origin.y);

    if (map.id === "belfry") return drawBelfry(this, origin.x, origin.y);
    if (map.id === "belfry-top") return;
    if (map.id === "arena") return drawArena(this, origin.x, origin.y, true);
    if (map.id === "tavern") return drawTavern(this, origin.x, origin.y, true);
    if (map.id === "library") return drawLibrary(this, origin.x, origin.y, true);
    if (map.id === "market") return drawMarket(this, origin.x, origin.y, true);
    const named = new Set<string>();
    for (const region of map.regions) {
      if (named.has(region.name)) continue;
      named.add(region.name);
      const box = this.boxOf(map, region);
      this.add
        .text((box.left + box.right) / 2, (box.top + box.bottom) / 2, region.name, {
          fontFamily: "sans-serif",
          fontSize: "16px",
          color: "#ffffff",
          resolution: canvasPxPerTownPx(),
        })
        .setOrigin(0.5)
        .setAlpha(0.5);
    }
    for (const lot of map.lots) {
      if (lot.name === "円形闘技場") {
        const box = this.boxOf(map, lot);
        drawArena(this, box.left, box.top, false);
        this.drawBuildingName({ ...box, top: box.top + TILE_PX }, lot);
        continue;
      }
      if (lot.name === "酒場") {
        const box = this.boxOf(map, lot);
        drawTavern(this, box.left, box.top - 64, false);
      }
      if (lot.name === "図書館") {
        const box = this.boxOf(map, lot);
        drawLibrary(this, box.left, box.top, false);
      }
      if (lot.name === "市場・商館") {
        const box = this.boxOf(map, lot);
        drawMarket(this, box.left, box.top, false);
      }
      if (lot.built) this.drawBuildingName(this.boxOf(map, lot), lot);
      else if (!lot.name.startsWith("工房 ")) this.drawSite(this.boxOf(map, lot), lot.name);
    }
  }

  // 建設予定地。破線で囲い、四隅に杭を打ち、真ん中に名前の札を立てる。中は歩ける。
  private drawSite(box: Box, name: string) {
    const inset = 3;
    const left = box.left + inset;
    const top = box.top + inset;
    const right = box.right - inset;
    const bottom = box.bottom - inset;
    const g = this.add.graphics().lineStyle(2, SITE_LINE, 0.85);
    const dash = (x1: number, y1: number, x2: number, y2: number) => {
      const length = Math.hypot(x2 - x1, y2 - y1);
      for (let d = 0; d < length; d += 10) {
        const t1 = d / length;
        const t2 = Math.min(d + 6, length) / length;
        g.lineBetween(x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1, x1 + (x2 - x1) * t2, y1 + (y2 - y1) * t2);
      }
    };
    dash(left, top, right, top);
    dash(right, top, right, bottom);
    dash(right, bottom, left, bottom);
    dash(left, bottom, left, top);
    g.fillStyle(POST);
    for (const [x, y] of [
      [left, top],
      [right, top],
      [left, bottom],
      [right, bottom],
    ] as const) {
      g.fillRect(x - 3, y - 3, 6, 6);
    }
    const sign = this.add
      .text((box.left + box.right) / 2, (box.top + box.bottom) / 2, `${name}\n建設予定地`, {
        fontFamily: "sans-serif",
        fontSize: "11px",
        color: "#fff7e8",
        align: "center",
        lineSpacing: 1,
        resolution: canvasPxPerTownPx(),
      })
      .setOrigin(0.5)
      .setDepth(0.5);
    const pad = 4;
    const board = this.add
      .graphics()
      .fillStyle(POST)
      .fillRect(sign.x - 1.5, sign.y + sign.height / 2, 3, 6)
      .fillStyle(SIGN)
      .fillRoundedRect(sign.x - sign.width / 2 - pad, sign.y - sign.height / 2 - pad / 2, sign.width + pad * 2, sign.height + pad, 3)
      .lineStyle(1, POST)
      .strokeRoundedRect(sign.x - sign.width / 2 - pad, sign.y - sign.height / 2 - pad / 2, sign.width + pad * 2, sign.height + pad, 3)
      .setDepth(0.4);
    return [g, board, sign];
  }

  private drawBuildingName(box: Box, lot: Lot): void {
    this.add
      .text((box.left + box.right) / 2, box.top + TILE_PX, lot.name, {
        fontFamily: "sans-serif",
        fontSize: "13px",
        color: "#ffffff",
        stroke: "#3a2418",
        strokeThickness: 3,
        resolution: canvasPxPerTownPx(),
      })
      .setOrigin(0.5)
      .setDepth(0.5);
  }

  // カメラの倍率と、自分の丸を置くところと、映す範囲（自分のいるマップ）を決める。画面の大きさが変わるたびと、ほかのマップに移ったときに決め直す。
  // 1 マスを TILE_CSS_PX の大きさに見せる。建物の中も外と同じ大きさにし、画面に入りきらない部屋では、カメラが自分を追う。canvas は端末の解像度で描くので（client/src/main.ts）、その分も寄せる。
  // 自分の丸は、上のつながり具合と「メニュー」の段・町にいる人の段と、下の吹き出しを打つ欄に隠れない範囲の真ん中に置く。
  private frame(): void {
    const canvas = this.game.canvas.getBoundingClientRect();
    const { followOffsetY, bounds } = framing(
      coveredByBars(canvas),
      { width: this.here.width * TILE_PX, height: this.here.height * TILE_PX },
      TILE_CSS_PX / TILE_PX,
      { width: canvas.width, height: canvas.height },
      this.here.id === OUTDOOR.id ? 0 : coveredByMinimap(canvas),
    );
    const origin = this.originOf(this.here.id);
    this.followOffsetY = followOffsetY;
    this.cameras.main
      .setZoom(canvasPxPerTownPx())
      .setBounds(origin.x + bounds.x, origin.y + bounds.y, bounds.width, bounds.height)
      .setFollowOffset(0, followOffsetY);
  }

  private addAvatar(presence: Presence): Avatar {
    const isYou = presence.memberId === this.town.you;
    const body = this.add.circle(0, 0, TILE_PX * 0.38, colorOf(presence.memberId)).setDepth(1);
    if (isYou) {
      body.setStrokeStyle(RING_PX, roleNumber("nameplate-text"));
      this.cameras.main.startFollow(body, true, 1, 1, 0, this.followOffsetY);
    }
    const label = this.add
      .text(0, 0, presence.name, {
        fontFamily: "sans-serif",
        fontSize: "12px",
        color: roleHex(isYou ? "nameplate-self" : "nameplate-text"),
        stroke: roleHex("nameplate-bg"),
        strokeThickness: 3,
        resolution: canvasPxPerTownPx(),
      })
      .setOrigin(0.5, 1)
      .setDepth(1);
    const mic = this.add.circle(0, 0, 4).setDepth(3);
    const avatar: Avatar = { body, mic, label, bubble: new SpeechBubble(this), stamp: new StampMark(this) };
    this.avatars.set(presence.memberId, avatar);
    void avatarIcon(presence.memberId).then(canvas => {
      if (!canvas || !body.active) return;
      const key = "avatar:" + presence.memberId;
      if (!this.textures.exists(key) && !this.textures.addCanvas(key, canvas)) return;
      // 自分の白い線は丸の縁をまたいで描かれるので、アイコンを線の内側の半分まで広げ、縁の太さをほかの人とそろえる。
      const size = 2 * (body.radius - (isYou ? RING_PX / 2 : RING_PX));
      avatar.icon = this.add.image(body.x, body.y, key).setDepth(1).setDisplaySize(size, size).setVisible(body.visible);
    });
    return avatar;
  }

  private continueAt?: { step: Tile; time: number } | undefined;

  // 最後に押した向き（離したら undefined）。断られた道は、送ったときではなく、いま押している向きでやり直す。
  private pressing: Tile | undefined;
  private walkByKey(step?: Tile): void {
    this.continueAt = undefined;
    this.pressing = step;
    const now = this.town.serverNow();
    const me = this.me(now);
    if (!me || me.map === "belfry-top" || (this.arrival && !this.arrival.landed)) return;
    const map = mapOf(this.town.layout, me.map), start = routePoint(map, me.motion, now, step ? "nearest" : "ahead");
    const { path, more } = step ? keyPath(map, start, step)
      : { path: [start] as const, more: false };
    if (path.length === 1 && now >= walkEndsAt(me.motion)) return;
    const result = walk(this.town.layout, me, me.map, path, now);
    if (!result.ok) return;
    if (step && more) this.continueAt = { step, time: walkEndsAt(result.placed.motion) - 150 };
    this.town.move(result.placed, path, now, () => this.walkByKey(this.pressing));
  }

  private walkTo(tapped: Tile): void {
    const now = this.town.serverNow();
    const me = this.me(now);
    if (me === undefined || me.map !== this.here.id || (this.arrival !== null && !this.arrival.landed)) return;
    const map = mapOf(this.town.layout, me.map);
    // 壁の上や、行けないマスをタップしたときは、歩かない。
    const path = tapPath(map, routePoint(map, me.motion, now), tapTarget(map, tapped, this.town.layout));
    if (path !== null) {
      const result = walk(this.town.layout, me, me.map, path, now);
      if (!result.ok) return;
      this.continueAt = undefined;
      this.town.move(result.placed, path, now, () => this.walkTo(tapped));
    }
  }

  private originOf(map: MapId): Point {
    return this.origins.get(map) ?? { x: 0, y: 0 };
  }

  // マップの上のマスの四角を、1 枚の絵の上の町の px の四角にする。
  private boxOf(map: TownMap, { x, y, width, height }: TileRect): Box {
    const origin = this.originOf(map.id);
    return {
      left: origin.x + x * TILE_PX,
      top: origin.y + y * TILE_PX,
      right: origin.x + (x + width) * TILE_PX,
      bottom: origin.y + (y + height) * TILE_PX,
    };
  }
}

// 上の段の町にいる人の一覧（client/src/online-bar.ts）の点と、同じ色にする。
function colorOf(memberId: MemberId): number {
  return Phaser.Display.Color.HSLToColor(avatarHue(memberId) / 360, 0.65, 0.6).color;
}
