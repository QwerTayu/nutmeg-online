import { lookBlocked } from "../keys";
import { inLeftHalf } from "../stick";

// 自分の目線で、なぞって見回す操作。指は画面の右半分、マウスとペンはどこでも。左半分の指は歩く（client/src/stick.ts）。
// マウスを動かさずに離したら、押したところへ歩く（tap）。

// 押してからこの長さ（CSS px）より動かしたら、なぞったと見る。
const SLOP = 6;

export type LookInput = {
  // 自分の目線で、見回せるか。
  readonly active: () => boolean;
  // 前に呼んだときから (dx, dy) だけなぞった（CSS px）。
  readonly sweep: (dx: number, dy: number) => void;
  // ここを押したら歩いてよいか。押したときに聞く。人と掲示板の上は、そちらを押したと見る。
  readonly walks: (event: PointerEvent) => boolean;
  readonly tap: (event: PointerEvent) => void;
};

// 返す関数は、毎フレーム呼ぶ。押している間に見回せなくなっていたら、そこで押すのをやめたことにする。
// 呼ばないと、押したまま見え方や欄が替わって戻ったときに、古い押下が残り、離したところへ歩き出す。
export function listenForLook(canvas: HTMLElement, { active, sweep, walks, tap }: LookInput): () => void {
  let hold: { readonly id: number; readonly x0: number; readonly y0: number; readonly walks: boolean; x: number; y: number; moved: boolean } | undefined;
  const ready = () => active() && !lookBlocked();
  const check = () => {
    if (hold === undefined || ready()) return;
    const { id } = hold;
    hold = undefined;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  };
  canvas.addEventListener("pointerdown", event => {
    const touch = event.pointerType === "touch";
    if (hold !== undefined || event.button !== 0 || !ready() || (touch && inLeftHalf(canvas, event))) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    canvas.setPointerCapture(id);
    hold = { id, x0: x, y0: y, x, y, moved: false, walks: !touch && walks(event) };
  });
  canvas.addEventListener("pointermove", event => {
    check();
    if (event.pointerId !== hold?.id) return;
    const { clientX: x, clientY: y } = event, dx = x - hold.x, dy = y - hold.y;
    hold.x = x;
    hold.y = y;
    hold.moved ||= Math.hypot(x - hold.x0, y - hold.y0) > SLOP;
    if (hold.moved) sweep(dx, dy);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, event => {
    if (event.pointerId !== hold?.id) return;
    const { moved, walks: free } = hold;
    hold = undefined;
    if (type === "pointerup" && free && !moved && ready()) tap(event);
  });
  return check;
}
