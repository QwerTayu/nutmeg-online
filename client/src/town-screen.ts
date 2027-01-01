import type { Point, StampId } from "@nutmeg/shared";

// 開発中だけ両方の町が window に置く。位置はページの上の CSS px。
// body はマスに合わせる点（丸の中心・足元）。3D は遠近があるので頭の x も別に読む。
type Box = { left: number; right: number; top: number; bottom: number };
export type AvatarOnScreen = {
  memberId: string;
  name: string;
  mic: number | null;
  hasIcon: boolean;
  body: Point;
  radius: number;
  headX: number;
  bubble: (Point & { text: string; top: number; left: number; right: number }) | null;
  stamp: (Point & { stampId: StampId; emoji: string; hasImage: boolean }) | null;
};
export type PlazaOnScreen = {
  // 鐘楼が建ち終わったら、札を出さないので null。
  facility: (Box & { label: string; bar: number }) | null;
  monitor: Box & { text: string; scroll: { offset: number; max: number } };
};
export type TownScreen = {
  avatarsOnScreen(): AvatarOnScreen[];
  plazaOnScreen(): PlazaOnScreen | null;
  workshopSigns(): [string, number][];
};
