import { expect, test } from "vitest";
import { CORNER, TAIL, type Talk, ownHead, placeTalks } from "./talk-layout";

const size = { width: 390, height: 844 };
const covered = { top: 64, bottom: 60 };
const head = (x: number, y: number) => ({ x, y, top: y - 32, onScreen: true });
const talk = (id: string, x: number, y: number, more: Partial<Talk> = {}): Talk =>
  ({ id, head: head(x, y), bubble: { at: 1000, width: 200, height: 45 }, stamp: null, ...more });
const place = (talks: Talk[], avoid: Parameters<typeof placeTalks>[3] = []) => placeTalks(talks, size, covered, avoid);

test("吹き出しは名前の札のすぐ上に出し、スタンプはその上に積む", () => {
  const spot = place([talk("a", 195, 400, { stamp: { at: 2000, width: 44, height: 44 } })]).get("a")!;
  expect(spot).toEqual({ left: 95, tip: 366, stem: 0, stampBottom: 319 });
  const alone = place([talk("a", 195, 400, { bubble: null, stamp: { at: 2000, width: 44, height: 44 } })]).get("a")!;
  expect(alone.stampBottom).toBe(364);
});

test("画面の端では横にずらすが、しっぽが吹き出しから外れるほどはずらさない", () => {
  expect(place([talk("a", 60, 400)]).get("a")!.left).toBe(8);
  expect(place([talk("a", 330, 400)]).get("a")!.left).toBe(390 - 8 - 200);
  const edge = place([talk("a", 390, 400)]).get("a")!.left;
  expect(390 - edge).toBe(200 - CORNER - TAIL);
});

test("近くの人の吹き出しと重なれば、あとから出た方を上に積み、頭の上まで線を引く", () => {
  const early = talk("a", 180, 400), late = talk("b", 220, 400, { bubble: { at: 2000, width: 200, height: 45 } });
  for (const talks of [[early, late], [late, early]]) {
    const spots = place(talks);
    expect(spots.get("a")).toMatchObject({ tip: 366, stem: 0 });
    expect(spots.get("b")).toMatchObject({ tip: 366 - 45 - 4, stem: 49 });
  }
});

test("上の欄の下に隠れる吹き出しは、欄のすぐ下まで下げ、下の欄に隠れる吹き出しは、欄のすぐ上まで上げる", () => {
  expect(place([talk("a", 195, 70)]).get("a")).toMatchObject({ tip: 64 + 8 + 45, stem: 0 });
  expect(place([talk("a", 195, 840)]).get("a")).toMatchObject({ tip: 844 - 60 - 8, stem: 30 });
});

test("右下の小さい地図と重なる吹き出しは、地図の上に出す", () => {
  const spot = place([talk("a", 320, 720)], [{ left: 264, right: 380, top: 655, bottom: 772 }]).get("a")!;
  expect(spot.tip).toBe(655 - 4);
});

test("自分の目線の自分のひとことは、下の欄のすぐ上の、ボタンにも小さい地図にも重ならないところに出す", () => {
  for (const [width, height] of [[390, 844], [844, 390], [360, 640]] as const) {
    const size = { width, height }, covered = { top: 64, bottom: 60 };
    const map = { left: width - 130, right: width - 10, top: height - 190, bottom: height - 70 }, button = { left: 10, right: 130, top: height - 114, bottom: height - 70 };
    const own = { id: "me", head: ownHead(size, covered, [map, button], 216), bubble: { at: 1, width: 216, height: 45 }, stamp: null };
    const { left, tip } = placeTalks([own], size, covered, [map, button]).get("me")!, box = { left, right: left + 216, top: tip - 45, bottom: tip };
    for (const other of [map, button]) expect(box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom).toBe(false);
    expect(box.left).toBeGreaterThanOrEqual(0);
    // 下の欄の上の端から、ボタン 1 段分の中にある。
    expect(height - 60 - tip).toBeLessThan(70);
  }
});
