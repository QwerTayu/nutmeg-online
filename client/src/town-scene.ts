import { type MemberId, type Point, type Presence, TOWN_MAP, type Tile, type TileRect, positionAt, tileAhead } from "@nutmeg/shared";
import Phaser from "phaser";
import townJson from "../../assets/maps/town.json";
import tilesUrl from "../../assets/tiles/placeholder.png";
import type { TownConnection } from "./connection";
import { type Covered, framing } from "./framing";
import { findPath } from "./path";
import { type Box, ClockTower, NewsMonitor } from "./plaza-view";
import { TILE_CSS_PX, TILE_PX, canvasPxPerTownPx } from "./scale";
import { SpeechBubble, StampMark } from "./talk-view";

type Avatar = {
  readonly body: Phaser.GameObjects.Arc;
  readonly label: Phaser.GameObjects.Text;
  readonly bubble: SpeechBubble;
  readonly stamp: StampMark;
};

export class TownScene extends Phaser.Scene {
  private readonly town: TownConnection;
  private readonly avatars = new Map<MemberId, Avatar>();
  private tower: ClockTower | undefined;
  private monitor: NewsMonitor | undefined;
  // カメラの真ん中を、自分の丸からどれだけずらすか（frame が決める）。
  private followOffsetY = 0;

  constructor(town: TownConnection) {
    super("town");
    this.town = town;
  }

  preload(): void {
    this.load.image("tiles", tilesUrl);
    this.load.tilemapTiledJSON("town", townJson);
  }

  create(): void {
    // タイルを拡大するので、となりのタイルの色がにじまないように、近いピクセルをそのまま使う。
    this.textures.get("tiles").setFilter(Phaser.Textures.FilterMode.NEAREST);
    const tilemap = this.make.tilemap({ key: "town" });
    const tileset = tilemap.addTilesetImage("placeholder", "tiles");
    if (tileset === null) throw new Error("町の地図に、タイルセット placeholder がない");
    tilemap.createLayer("ground", tileset);

    for (const region of TOWN_MAP.regions) {
      this.add
        .text((region.x + region.width / 2) * TILE_PX, (region.y + region.height / 2) * TILE_PX, region.name, {
          fontFamily: "sans-serif",
          fontSize: "16px",
          color: "#ffffff",
          resolution: canvasPxPerTownPx(),
        })
        .setOrigin(0.5)
        .setAlpha(0.5);
    }

    // 時計塔とモニターは、地図の structures の四角に描く。四角の中のマスは歩けない。
    this.tower = new ClockTower(this, boxOf(TOWN_MAP.structures.tower));
    this.monitor = new NewsMonitor(this, boxOf(TOWN_MAP.structures.monitor));

    this.frame();
    this.scale.on(Phaser.Scale.Events.RESIZE, () => this.frame());

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      const { x, y } = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.walkTo({ x: Math.floor(x / TILE_PX), y: Math.floor(y / TILE_PX) });
    });

    // 確かめるスクリプト（scripts/check-rejoin.ts）が、マスを画面のどこでタップすればよいかと、丸の頭の上に何が出ているかを読む。開発中だけ置く。
    if (import.meta.env.DEV) {
      Object.assign(window, {
        tileOnScreen: (tile: Tile) => this.tileOnScreen(tile),
        avatarsOnScreen: () => this.avatarsOnScreen(),
        plazaOnScreen: () => this.plazaOnScreen(),
      });
    }
  }

  override update(): void {
    this.tower?.show(this.town.facility);
    this.monitor?.show(this.town.news);
    for (const [memberId, avatar] of this.avatars) {
      if (this.town.members.has(memberId)) continue;
      avatar.body.destroy();
      avatar.label.destroy();
      avatar.bubble.destroy();
      avatar.stamp.destroy();
      this.avatars.delete(memberId);
    }
    const now = this.town.serverNow();
    const view = this.cameras.main.worldView;
    for (const presence of this.town.members.values()) {
      const avatar = this.avatars.get(presence.memberId) ?? this.addAvatar(presence);
      const { x, y } = positionAt(presence.motion, now);
      const centerX = (x + 0.5) * TILE_PX;
      avatar.body.setPosition(centerX, (y + 0.5) * TILE_PX);
      // 名前は、同じ人がつなぎ直すと（joined・snapshot）変わることがある。setText は、同じ文なら描き直さない。
      avatar.label.setText(presence.name).setPosition(centerX, y * TILE_PX - 2);
      // 名前の札の上に吹き出しを、その上にスタンプを出す。吹き出しがなければ、スタンプは札のすぐ上。
      const overLabel = avatar.label.y - avatar.label.height - 1;
      const overBubble = avatar.bubble.show(this.town.said.get(presence.memberId), centerX, overLabel, now, view);
      avatar.stamp.show(this.town.stamped.get(presence.memberId), centerX, overBubble - 1, now);
    }
  }

  // カメラの倍率と、自分の丸を置くところを決める。画面の大きさが変わるたびに決め直す。
  // 1 マスを TILE_CSS_PX の大きさに見せる。canvas は端末の解像度で描くので（client/src/main.ts）、その分も寄せる。
  // 自分の丸は、上のつながり具合と「メニュー」の段と、下の吹き出しを打つ欄に隠れない範囲の真ん中に置く。
  private frame(): void {
    const { followOffsetY, bounds } = framing(
      this.coveredByBars(),
      { width: TOWN_MAP.width * TILE_PX, height: TOWN_MAP.height * TILE_PX },
      TILE_CSS_PX / TILE_PX,
    );
    this.followOffsetY = followOffsetY;
    this.cameras.main
      .setZoom(canvasPxPerTownPx())
      .setBounds(bounds.x, bounds.y, bounds.width, bounds.height)
      .setFollowOffset(0, followOffsetY);
  }

  // 町の canvas の上と下に、HTML の欄が重なっている高さ（CSS px）。
  private coveredByBars(): Covered {
    const canvas = this.game.canvas.getBoundingClientRect();
    const rect = (id: string) => document.getElementById(id)?.getBoundingClientRect();
    const topRow = Math.max(...["status", "menu-button"].map((id) => rect(id)?.bottom ?? canvas.top));
    const talk = document.getElementById("talk");
    const talkTop = talk === null || talk.hidden ? canvas.bottom : talk.getBoundingClientRect().top;
    return { top: Math.max(0, topRow - canvas.top), bottom: Math.max(0, canvas.bottom - talkTop) };
  }

  private addAvatar(presence: Presence): Avatar {
    const isYou = presence.memberId === this.town.you;
    const body = this.add.circle(0, 0, TILE_PX * 0.38, colorOf(presence.memberId));
    if (isYou) {
      body.setStrokeStyle(3, 0xffffff);
      this.cameras.main.startFollow(body, true, 1, 1, 0, this.followOffsetY);
    }
    const label = this.add
      .text(0, 0, presence.name, { fontFamily: "sans-serif", fontSize: "12px", color: "#ffffff", resolution: canvasPxPerTownPx() })
      .setOrigin(0.5, 1)
      .setDepth(1);
    const avatar = { body, label, bubble: new SpeechBubble(this), stamp: new StampMark(this) };
    this.avatars.set(presence.memberId, avatar);
    return avatar;
  }

  private walkTo(target: Tile): void {
    const me = this.town.you === null ? undefined : this.town.members.get(this.town.you);
    if (me === undefined) return;
    // 壁の上や、行けないマスをタップしたときは、歩かない。
    const path = findPath(TOWN_MAP, tileAhead(me.motion, this.town.serverNow()), target);
    if (path !== null) this.town.send({ t: "move", path });
  }

  // マスの真ん中が、ページのどこ（CSS px）に描かれているか。
  private tileOnScreen(tile: Tile): Point {
    return this.worldOnScreen({ x: (tile.x + 0.5) * TILE_PX, y: (tile.y + 0.5) * TILE_PX });
  }

  // 町の上の点が、ページのどこ（CSS px）に描かれているか。カメラは画面の真ん中を中心に拡大する。
  private worldOnScreen(point: Point): Point {
    const camera = this.cameras.main;
    const canvas = this.game.canvas.getBoundingClientRect();
    const cssPerPx = canvas.width / this.scale.width;
    const onCamera = (world: number, scroll: number, size: number) => size / 2 + (world - scroll - size / 2) * camera.zoom;
    return {
      x: canvas.left + onCamera(point.x, camera.scrollX, camera.width) * cssPerPx,
      y: canvas.top + onCamera(point.y, camera.scrollY, camera.height) * cssPerPx,
    };
  }

  // 町の上の四角が、ページのどこ（CSS px）に描かれているか。
  private boxOnScreen(box: Box): Box {
    const topLeft = this.worldOnScreen({ x: box.left, y: box.top });
    const bottomRight = this.worldOnScreen({ x: box.right, y: box.bottom });
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
  }

  // 時計塔の札と棒、モニターの文と、それぞれのページの上の四角（CSS px）。
  private plazaOnScreen() {
    const tower = this.tower?.drawn();
    const monitor = this.monitor?.drawn();
    if (tower == null || monitor === undefined) return null;
    return {
      facility: { label: tower.label, bar: tower.bar, ...this.boxOnScreen(tower.box) },
      monitor: { text: monitor.text, ...this.boxOnScreen(monitor.box) },
    };
  }

  // 描いている丸と、その頭の上に今見えている吹き出しとスタンプの、ページの上の位置（CSS px）。
  private avatarsOnScreen() {
    return [...this.avatars].map(([memberId, { body, label, bubble, stamp }]) => {
      const center = this.worldOnScreen(body);
      const bubbleDrawn = bubble.drawn();
      const stampDrawn = stamp.drawn();
      return {
        memberId,
        name: label.text,
        body: center,
        radius: center.y - this.worldOnScreen({ x: body.x, y: body.y - body.radius }).y,
        bubble: bubbleDrawn && {
          text: bubbleDrawn.text,
          ...this.worldOnScreen(bubbleDrawn),
          top: this.worldOnScreen({ x: bubbleDrawn.x, y: bubbleDrawn.top }).y,
          left: this.worldOnScreen({ x: bubbleDrawn.left, y: bubbleDrawn.y }).x,
          right: this.worldOnScreen({ x: bubbleDrawn.right, y: bubbleDrawn.y }).x,
        },
        stamp: stampDrawn && { emoji: stampDrawn.emoji, ...this.worldOnScreen(stampDrawn) },
      };
    });
  }
}

// マスの四角を、町の px の四角にする。
function boxOf({ x, y, width, height }: TileRect): Box {
  return { left: x * TILE_PX, top: y * TILE_PX, right: (x + width) * TILE_PX, bottom: (y + height) * TILE_PX };
}

function colorOf(memberId: MemberId): number {
  let hash = 0;
  for (const char of memberId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return Phaser.Display.Color.HSLToColor((hash % 360) / 360, 0.65, 0.6).color;
}
