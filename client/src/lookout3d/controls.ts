import type { TownConnection } from "../connection";
import { settle, type MemberId, type Presence, SAY_SHOWN_MS, STAMPS, STAMP_SHOWN_MS } from "@nutmeg/shared";
import type { Said, Stamped } from "../connection";
import { keysBlocked } from "../keys";
import { stampUrl } from "../stamps";
import { fade } from "../talk-time";
import { Turning, turn } from "./turn";
import "../town3d.css";
import "./controls.css";

export function upstairs(town: TownConnection, now: number) {
  return [...town.members.values()].filter(person => settle(town.layout, person, now).map === "belfry-top");
}

// 渡すのはこの地図にいる人だけ。ひとこととスタンプを合わせて、新しい 3 件を下から並べる。出ている時間は町と同じ。
export function recent(
  people: Iterable<Pick<Presence, "memberId" | "name">>,
  { said, stamped }: { readonly said: ReadonlyMap<MemberId, Said>; readonly stamped: ReadonlyMap<MemberId, Stamped> },
  now: number,
) {
  return Array.from(people)
    .flatMap(({ memberId, name }) =>
      [said.get(memberId), stamped.get(memberId)].flatMap((line) => {
        if (!line) return [];
        const opacity = fade(now - line.at, line.t === "said" ? SAY_SHOWN_MS : STAMP_SHOWN_MS);
        return opacity > 0 ? [{ name, line, opacity }] : [];
      }),
    )
    .sort((a, b) => b.line.at - a.line.at)
    .slice(0, 3);
}

// ready が false の間（景色がまだ出ていない）は、見回せない。降りるボタンは効く。
export function controls(surface: HTMLElement, degrees: () => number, down: () => void, ready = () => true) {
  const motion = new Turning(),
    calm = matchMedia("(prefers-reduced-motion: reduce)");
  const bar = document.createElement("div"),
    messages = document.createElement("div");
  bar.className = "lookout-controls";
  messages.className = "lookout-lines";
  messages.setAttribute("aria-live", "polite");
  const rows = Array.from({ length: 3 }, () => Object.assign(document.createElement("div"), { hidden: true }));
  messages.append(...rows);
  const drawn: { name: string; line: Said | Stamped }[] = [];
  function talk(...args: Parameters<typeof recent>) {
    const lines = recent(...args);
    rows.forEach((row, i) => {
      const entry = lines[i];
      row.hidden = !entry;
      if (!entry) return;
      row.style.opacity = String(entry.opacity);
      const { name, line } = entry;
      if (drawn[i]?.line === line && drawn[i].name === name) return;
      drawn[i] = { name, line };
      if (line.t === "said") row.replaceChildren(name + "　" + line.text);
      else {
        // 絵を読めなければ、絵文字の文字が出る。
        const image = document.createElement("img");
        image.alt = STAMPS[line.stampId].emoji;
        image.src = stampUrl(line.stampId);
        row.replaceChildren(name + "　", image);
      }
    });
  }
  function rotate(by: number) {
    if (!ready()) return;
    motion.stop();
    motion.view = turn(motion.view, by, 0);
  }
  function button(label: string, press: () => void) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = press;
    bar.append(b);
    return b;
  }
  const back = button("階段を降りる", down);
  back.className = "lookout-back";
  back.insertAdjacentHTML("afterbegin", '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>');
  button("左", () => rotate(-45)).setAttribute("aria-label", "左へ45度");
  button("右", () => rotate(45)).setAttribute("aria-label", "右へ45度");
  document.body.append(bar, messages);
  const events = new AbortController(),
    options = { signal: events.signal };
  // ジョイスティック（client/src/stick.ts）と同じく、ほかの欄を開いている間は、なぞってもキーを押しても動かさない。
  const blocked = () => !ready() || keysBlocked() || document.querySelector(".audio-panel:not([hidden])");
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || blocked() || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      if (!e.repeat) rotate(e.key === "ArrowLeft" ? -45 : 45);
    },
    options,
  );
  let last: PointerEvent | undefined;
  surface.classList.add("lookout-drag");
  surface.addEventListener(
    "pointerdown",
    (e) => {
      if (last || e.button !== 0 || blocked()) return;
      surface.setPointerCapture(e.pointerId);
      motion.stop();
      last = e;
    },
    options,
  );
  surface.addEventListener(
    "pointermove",
    (e) => {
      if (last?.pointerId !== e.pointerId) return;
      if (blocked()) return end(e);
      motion.drag(e.clientX - last.clientX, e.clientY - last.clientY, e.timeStamp - last.timeStamp, degrees());
      last = e;
    },
    options,
  );
  function end(e: PointerEvent) {
    if (last?.pointerId !== e.pointerId) return;
    if (e.type !== "pointerup" || e.timeStamp - last.timeStamp > 80 || calm.matches) motion.stop();
    last = undefined;
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) surface.addEventListener(name, end, options);
  return {
    talk,
    frame(ms: number) {
      if (!last) motion.slide(ms, calm.matches);
      return motion.view;
    },
    dispose() {
      events.abort();
      if (last && surface.hasPointerCapture(last.pointerId)) surface.releasePointerCapture(last.pointerId);
      surface.classList.remove("lookout-drag");
      bar.remove();
      messages.remove();
    },
  };
}
