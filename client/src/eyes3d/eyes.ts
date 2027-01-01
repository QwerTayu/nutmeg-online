import { type Motion, type Point, type TownMap, distance, tileOf, walkEndsAt } from "@nutmeg/shared";
import { MathUtils, Vector3 } from "three";
import { ease } from "../display3d/board-pose";
import { EYE_HEIGHT, FOV, type Pose, VOXELS, cameraOffset } from "../view3d";

// 自分の目線（自分の目の高さから町と部屋を見る見え方）にしているかと、斜め上からの見え方との間の移り方。
// DOM と three.js の物は触らない。入力は look.ts・keys.ts・stick.ts、ボタンは switch.ts、空と遠景は horizon.ts、つなぐのは client/src/town3d.ts。

export { EYE_HEIGHT };
// 入ったときの、見下ろす角度（ラジアン）。
const LEVEL = 0.04;
// 見上げる限度と、見下ろす限度。
const UP = -0.7, DOWN = 0.9;
// CSS で 1 px なぞると回る角度。
const SWEEP = 0.32 * MathUtils.DEG2RAD;
// 2 つの見え方の間を移る時間（秒）。
const SECONDS = 0.6;
// 矢印キーで回る速さ（1 秒あたりのラジアン）。
export const SPIN_SPEED = 1.9;
// 初めて切り替えるときに、用意を待つ上限（ms）。過ぎたら、あるものだけで切り替える。
export const PREPARE_LIMIT = 10_000;
// 目から注視点までの距離（ボクセル）。見え方は変わらない。掲示板に寄る動き（poseBetween）の、出発点になる。
const AHEAD = 2 * VOXELS;
// 近い面。壁ぎわに立ったときに、壁が欠けない近さにする。斜め上からは、今までどおり 4。
export const nearOf = (share: number): number => (share > 0 ? 2 : 4);

// 縦の画角（度）。縦に長い画面ほど広くし、横に見える幅を保つ。
export const eyesFov = (aspect: number): number => Math.max(58, 74 - 14 * Math.max(0, aspect - 0.46));
// share だけ自分の目線に寄ったときの画角。
export const fovAt = (aspect: number, share: number): number => MathUtils.lerp(FOV, eyesFov(aspect), share);

// 1 ボクセルが、画面の CSS の px でこれより小さくなる距離では、遠くの物を粗い形で描く。
const FINE = 1.4;
// 縦の画角 fov（度）、高さ height の画面で、ボクセルの形を見分けられる距離。
export const sharpness = (fov: number, height: number): number => height / (2 * Math.tan((fov * MathUtils.DEG2RAD) / 2)) / FINE;

export class Eyes {
  // ユーザーが、自分の目線を選んでいるか。見晴らし台などで使えない間も、覚えておく。
  wanted = false;
  // 今いるところで、自分の目線にしているか（移る途中も含む）。
  on = false;
  // 見下ろす角度（ラジアン。下が正）。横の向きは、斜め上からの見え方と同じ yaw を使う。
  pitch = LEVEL;
  // 用意を待ち始めた時刻と、待ち終えたか。待つのは初めの 1 回だけ。
  private since: number | undefined;
  private prepared = false;
  // 移った時間の割合（0〜1）。
  private progress = 0;
  // 毎フレーム作り直さないように使い回す、カメラの置き方。
  private readonly pose = { focus: new Vector3(), yaw: 0, elevation: 0, distance: 0 };
  private readonly offset = new Vector3();

  get waiting(): boolean { return this.wanted && !this.prepared; }
  // 自分の目線に寄った割合。動き出しと止まりぎわをゆっくりにする。
  get share(): number { return ease(this.progress); }
  // 自分の体の中から見ているか。この間は、自分の姿を出さない。
  get inside(): boolean { return this.progress > 0.6; }
  // 2 つの見え方の間を移っているか。
  get moving(): boolean { return this.progress !== Number(this.on); }

  // ボタンを押した。用意を待っている間は、何もしない。
  press(time: number): void {
    if (this.waiting) return;
    this.wanted = !this.wanted;
    this.pitch = LEVEL;
    if (this.waiting) this.since = time;
  }

  // 用意を待っているなら、待ち終えたかを調べる。ready は用意ができたか。
  prepare(time: number, ready: boolean): void {
    if (this.waiting && (ready || time - (this.since ??= time) >= PREPARE_LIMIT)) this.prepared = true;
  }

  // 毎フレーム、人を動かす前に呼ぶ。ready は用意ができたか、open は今いるところで使えるか（船に乗っている間は使えない）。calm なら、移る動きを見せない。
  advance(time: number, seconds: number, { ready, open, calm }: { readonly ready: boolean; readonly open: boolean; readonly calm: boolean }): void {
    this.prepare(time, ready);
    this.on = this.wanted && this.prepared && open;
    const step = calm ? 1 : seconds / SECONDS;
    this.progress = MathUtils.clamp(this.progress + (this.on ? step : -step), 0, 1);
  }

  // 扉をくぐった。幕で隠れているので、移る動きを見せずに、すぐその見え方にする。見晴らし台（open が false）では、斜め上からに戻しておく。
  jump(open: boolean): void {
    this.on = this.wanted && this.prepared && open;
    this.progress = Number(this.on);
    this.pitch = LEVEL;
  }

  // 指かマウスで (dx, dy) だけなぞった。景色をつかんで動かす向きに回し、足す yaw を返す。
  sweep(dx: number, dy: number): number {
    this.pitch = MathUtils.clamp(this.pitch - dy * SWEEP, UP, DOWN);
    return -dx * SWEEP;
  }

  // カメラの置き方。above は斜め上からの置き方で、feet は自分の足元。目の場所と見下ろす角度を、間で混ぜる。yaw はどちらも同じ。
  view(above: Pose, feet: Vector3): Pose {
    const { share, pose, offset } = this;
    if (share === 0) return above;
    const { yaw } = above;
    pose.yaw = yaw;
    pose.elevation = MathUtils.lerp(above.elevation, this.pitch, share);
    pose.distance = MathUtils.lerp(above.distance, AHEAD, share);
    const eye = pose.focus.copy(above.focus).add(cameraOffset(yaw, above.distance, above.elevation, offset));
    eye.set(MathUtils.lerp(eye.x, feet.x, share), MathUtils.lerp(eye.y, feet.y + EYE_HEIGHT, share), MathUtils.lerp(eye.z, feet.z, share));
    eye.sub(cameraOffset(yaw, pose.distance, pose.elevation, offset));
    return pose;
  }
}

// 扉へ歩くとき、扉の真ん中のこれだけ手前で目を止める（ボクセル。歩く速さで 0.03 秒）。
// 真ん中まで進むと、扉の面が近い面（nearOf）より手前に来て、建物の向こうが抜けて見える。
export const DOOR_STOP = 3;
// now に、目をどの時刻の場所に置くか。扉に着く直前だけ、now より前になる。
export function eyesTime(map: TownMap, motion: Motion, now: number): number {
  const end = tileOf(motion.path.at(-1) ?? motion.path[0]);
  if (!map.doors.some(({ tile }) => tile.x === end.x && tile.y === end.y)) return now;
  return Math.min(now, walkEndsAt(motion) - (DOOR_STOP / (motion.speed * VOXELS)) * 1000);
}

// 扉をくぐって map の at に着いたときの、扉を背にした向き（yaw）。中に入れば部屋の奥、外に出れば外。from から来られる扉がなければ undefined。
export function yawFromDoor(map: TownMap, from: TownMap["id"], at: Point): number | undefined {
  const doors = map.doors.filter(door => door.to.map === from).map(({ tile }) => ({ tile, far: distance(tile, at) })).sort((a, b) => a.far - b.far);
  const near = doors[0];
  // 扉の前に着いたのでなければ（つなぎ直して、離れたところに出たときなど）、扉の向きにはしない。
  if (near === undefined || near.far === 0 || near.far > 2) return undefined;
  return Math.atan2(at.x - near.tile.x, near.tile.y - at.y);
}
