import { type MemberId, type Presence, TOWN_BOUNDS, type Tile, positionAt, tileAhead } from "@nutmeg/shared";
import Phaser from "phaser";
import type { TownConnection } from "./connection";
import { lPath } from "./path";

export const TILE_PX = 32;

type Avatar = { readonly body: Phaser.GameObjects.Arc; readonly label: Phaser.GameObjects.Text };

export class TownScene extends Phaser.Scene {
  private readonly town: TownConnection;
  private readonly avatars = new Map<MemberId, Avatar>();

  constructor(town: TownConnection) {
    super("town");
    this.town = town;
  }

  create(): void {
    const grid = this.add.graphics({ lineStyle: { width: 1, color: 0x3a4258 } });
    for (let x = 0; x <= TOWN_BOUNDS.width; x++) grid.lineBetween(x * TILE_PX, 0, x * TILE_PX, TOWN_BOUNDS.height * TILE_PX);
    for (let y = 0; y <= TOWN_BOUNDS.height; y++) grid.lineBetween(0, y * TILE_PX, TOWN_BOUNDS.width * TILE_PX, y * TILE_PX);

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      this.walkTo({ x: Math.floor(pointer.worldX / TILE_PX), y: Math.floor(pointer.worldY / TILE_PX) });
    });
  }

  override update(): void {
    for (const [memberId, avatar] of this.avatars) {
      if (this.town.members.has(memberId)) continue;
      avatar.body.destroy();
      avatar.label.destroy();
      this.avatars.delete(memberId);
    }
    const now = this.town.serverNow();
    for (const presence of this.town.members.values()) {
      const avatar = this.avatars.get(presence.memberId) ?? this.addAvatar(presence);
      const { x, y } = positionAt(presence.motion, now);
      avatar.body.setPosition((x + 0.5) * TILE_PX, (y + 0.5) * TILE_PX);
      avatar.label.setPosition((x + 0.5) * TILE_PX, y * TILE_PX - 2);
    }
  }

  private addAvatar(presence: Presence): Avatar {
    const isYou = presence.memberId === this.town.you;
    const body = this.add.circle(0, 0, TILE_PX * 0.38, colorOf(presence.memberId));
    if (isYou) body.setStrokeStyle(3, 0xffffff);
    const label = this.add
      .text(0, 0, presence.name, { fontFamily: "sans-serif", fontSize: "12px", color: "#ffffff", resolution: 2 })
      .setOrigin(0.5, 1)
      .setDepth(1);
    const avatar = { body, label };
    this.avatars.set(presence.memberId, avatar);
    return avatar;
  }

  private walkTo(target: Tile): void {
    if (target.x < 0 || target.y < 0 || target.x >= TOWN_BOUNDS.width || target.y >= TOWN_BOUNDS.height) return;
    const me = this.town.you === null ? undefined : this.town.members.get(this.town.you);
    if (me === undefined) return;
    this.town.send({ t: "move", path: lPath(tileAhead(me.motion, this.town.serverNow()), target) });
  }
}

function colorOf(memberId: MemberId): number {
  let hash = 0;
  for (const char of memberId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return Phaser.Display.Color.HSLToColor((hash % 360) / 360, 0.65, 0.6).color;
}
