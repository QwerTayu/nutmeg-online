import { expect, test, vi } from "vitest";
import { facilityDone, workshopFraction } from "./plaza";
import { BellTower } from "./plaza-view";

vi.mock("phaser", () => ({ default: {} }));
// 字の幅は、canvas のない所では測れない。
vi.mock("./wrap", () => ({ measurer: () => () => 0 }));

test("鐘楼の札は、建ち終わるまでだけ出す", () => {
  expect([0, 4, 5].map(stage => facilityDone({ stage }))).toEqual([false, false, true]);
});

test("工房の棒は、PJ の工房が建ち終わるまでだけ出す", () => {
  const at = (kind: "PJ" | "TM", stage: number, progress: number) => workshopFraction({ kind, stage, progress });
  expect([at("PJ", 1, 0), at("PJ", 2, 5), at("PJ", 3, 0), at("TM", 1, 0)]).toEqual([0, 0.75, undefined, undefined]);
});

test("2D の鐘楼は、描く前と、建ち終わって札を出さないときを区別して返す", () => {
  const pen: object = new Proxy({}, { get: () => () => pen });
  const label = { text: "", visible: true, y: 0, height: 0, setText(text: string) { this.text = text; return this; }, setVisible(visible: boolean) { this.visible = visible; return this; } };
  const tower = Object.assign(Object.create(BellTower.prototype), { x: 0, baseY: 0, blocks: pen, bar: pen, label, flash: () => {} }) as BellTower;
  expect(tower.drawn()).toBeUndefined();
  tower.show({ stage: 4, progress: 0 });
  expect(tower.drawn()?.label).toBe("鐘楼 4/5");
  tower.show({ stage: 5, progress: 0 });
  expect(tower.drawn()).toBeNull();
});
