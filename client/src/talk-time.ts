// 吹き出しとスタンプを、出てから消えるまでどう見せるか。2D（talk-view.ts）と 3D（display3d/talk.ts）の町で同じにする。

// 消える前に、FADE_MS かけて薄くなる。
const FADE_MS = 400;
// スタンプは、出るときに STAMP_GROW_MS かけて大きくなる。
const STAMP_GROW_MS = 150;

// 出てから age たったときの濃さ。life の FADE_MS 手前から薄くなり、life で 0（消える）。
export function fade(age: number, life: number): number {
  return age >= life ? 0 : Math.min(1, (life - age) / FADE_MS);
}

// 出てから age たったときの、スタンプの大きさ（大きくなりきったときを 1 とする）。
export function stampScale(age: number): number {
  return Math.min(1, Math.max(0.6, 0.6 + (0.4 * age) / STAMP_GROW_MS));
}
