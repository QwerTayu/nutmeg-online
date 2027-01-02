import * as THREE from "three";
import {
  LOOK,
  type Look,
  type MemberId,
  type LookCode,
  encodeLook as encode,
  decodeLook,
  MATERIAL_RAMPS as RAMPS,
  SKIN_RAMPS as SKINS,
  HAIR_RAMPS as HAIRS,
} from "@nutmeg/shared";
import { build as rig, type Figure } from "../people3d/rig";
import { pose } from "../people3d/motion";
import { appearance as spec, initialLook, randomLook as random } from "../people3d/look";
import { rememberVisit } from "../came-before";
import { PROGRESS } from "../loading";
import { MORNING } from "../daylight";
import { deckScene } from "./deck";
import markup from "./creator.html?raw";
import "./creator.css";

const icon = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TABS = {
  species: ["種族", '<path d="M5 11 4 3l6 4h4l6-4-1 8a7 7 0 0 1-14 0Z"/><path d="M9.500 12v.5M14.500 12v.5"/>', "body"],
  face: ["顔", '<circle cx="12" cy="12" r="9"/><path d="M8.500 10v.5M15.500 10v.5M8.500 15c2 2 5 2 7 0"/>', "head"],
  hair: ["髪", '<path d="M4 20c0-3-1-5-1-9a9 9 0 0 1 18 0c0 4-1 6-1 9M7 14c0-3 1-4 3-5 2 1.500 5 2 7 1.500V14"/>', "head"],
  outfit: ["衣装", '<path d="m8 3-5 3 1.500 5L7 10v11h10V10l2.500 1L21 6l-5-3a4 4 0 0 1-8 0Z"/>', "body"],
  hat: [
    "帽子",
    '<path d="M2 17c3 2.500 17 2.500 20 0-1.500-1.500-3-2-4.500-2C17 9 15 6 12 6s-5 3-5.500 9c-1.500 0-3 .5-4.500 2Z"/><path d="M6.500 14c3 1.300 8 1.300 11 0"/>',
    "head",
  ],
} as const;
const swatch: Partial<Record<keyof Look, Record<string, readonly string[]>>> = {
  skin: SKINS,
  hairColor: HAIRS,
  eye: RAMPS,
  dye: RAMPS,
};
const GROUPS: Record<keyof typeof TABS, [keyof Look, string][]> = {
  species: [
    ["species", "種族"],
    ["ear", "耳と尻尾"],
  ],
  face: [
    ["skin", "肌"],
    ["eyes", "目"],
    ["eye", "瞳の色"],
    ["beard", "ひげ"],
  ],
  hair: [
    ["hairColor", "髪の色"],
    ["hair", "髪型"],
  ],
  outfit: [
    ["dye", "布の色"],
    ["outfit", "衣装"],
  ],
  hat: [["hat", "かぶり物"]],
};

function group(key: keyof Look, name: string): string {
  const colors = swatch[key];
  const buttons = LOOK[key].map(([value, label]) => {
    const attrs = `type="button" role="radio" data-k="${key}" data-v="${value}"`;
    const ramp = colors?.[value];
    if (!ramp) return `<button ${attrs}><canvas width="176" height="176" aria-hidden="true"></canvas>${label}</button>`;
    const sample = [2, 3, 1, 2].map(n => `<b style="background:${ramp[n]}"></b>`).join("");
    return `<button ${attrs} aria-label="${label}" title="${label}"><i>${sample}</i></button>`;
  });
  return `<section><h2 id="h-${key}">${name}</h2>
    <div class="${colors ? "dots" : "pics"}" role="radiogroup" aria-labelledby="h-${key}">${buttons.join("")}</div></section>`;
}

type Tab = keyof typeof TABS;
type Shot = { c: HTMLCanvasElement; s: Look; near: boolean; k: keyof Look; key: string };

export async function create(profile: { memberId: MemberId; name: string }, first: boolean, code?: LookCode) {
  const dialog = document.createElement("dialog");
  dialog.id = "creator";
  dialog.setAttribute("aria-label", "住人を作る");
  dialog.innerHTML = markup;
  const $ = (id: string) => dialog.querySelector<HTMLElement>("#" + id)!;
  const canvas = $("view") as HTMLCanvasElement,
    calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  $("tag").querySelector("span")!.textContent = profile.name;
  $("cancel").hidden = first;
  if (first) $("cancel").textContent = "あとで選ぶ";
  const go = $("go") as HTMLButtonElement,
    undo = $("undo") as HTMLButtonElement;
  if (!first) go.textContent = "この姿にする";
  const scene = new THREE.Scene(),
    booth = new THREE.Scene();
  const renderers: THREE.WebGLRenderer[] = [];
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  function build(choice: Look) {
    const figure = rig(spec(choice));
    for (const { joint, geometry } of figure.parts) figure.joints[joint].add(new THREE.Mesh(geometry, material));
    return figure;
  }
  const drop = (a: Figure) => a.parts.forEach((part) => part.geometry.dispose());
  let look = code ? decodeLook(code) : initialLook(profile.memberId),
    tab: Tab = "species",
    past: Look[] = [],
    me: Figure,
    turn = 0.35,
    waveAt = -9,
    hop = -9,
    clock = 0,
    leaving = false,
    leavable = !first;
  try {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderers.push(renderer);
    renderer.shadowMap.enabled = true;
    const camera = new THREE.PerspectiveCamera(30, 1, 4, 9000),
      tick = deckScene(scene);
    function dress() {
      if (me) {
        scene.remove(me.root);
        drop(me);
      }
      me = build(look);
      me.root.traverse((o) => {
        o.frustumCulled = false;
        if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
      });
      scene.add(me.root);
    }

    // 選択肢の絵。本人の今の姿に、その選択肢だけを当てはめて描く。スマホは WebGL の数が限られるので、
    // 大きい画面の左下を借りて描き、写してから、同じフレームの大きい絵で塗りつぶす。
    const eye = new THREE.PerspectiveCamera(24, 1, 4, 400);
    booth.add(new THREE.HemisphereLight(MORNING.skyC, MORNING.gnd, 2));
    const bulb = new THREE.DirectionalLight(MORNING.keyC, 2.7);
    bulb.position.set(-60, 80, 90);
    booth.add(bulb);
    let queue: Shot[] = [];
    function shoot({ c, s, near, k }: Shot) {
      const a = build(s);
      pose(a.joints, "idle", 0.8, 0);
      a.root.rotation.y = k === "hair" ? 0.62 : -0.4;
      booth.add(a.root);
      const face = ["hair", "eyes", "beard"].includes(k),
        y = face ? 26.5 : near ? 30 : 18.5,
        d = face ? 50 : near ? 60 : 104;
      eye.position.set(0, y + d * 0.16, d);
      eye.lookAt(0, y, 0);
      const side = 176 / renderer.getPixelRatio();
      renderer.setViewport(0, 0, side, side);
      renderer.setScissor(0, 0, side, side);
      renderer.setScissorTest(true);
      renderer.render(booth, eye);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, innerWidth, innerHeight);
      c.getContext("2d")!.clearRect(0, 0, 176, 176);
      c.getContext("2d")!.drawImage(canvas, 0, canvas.height - 176, 176, 176, 0, 0, 176, 176);
      booth.remove(a.root);
      drop(a);
    }
    function panel(keep = false) {
      const body = $("body"),
        top = keep ? body.scrollTop : 0,
        held = (document.activeElement as HTMLElement)?.dataset;
      dialog.querySelectorAll<HTMLElement>("#tabs button").forEach((b) => {
        const on = b.dataset.tab === tab;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      $("body").setAttribute("aria-labelledby", "tab-" + tab);
      const list = GROUPS[tab].filter(([k]) => k !== "ear" || look.species === "beast");
      if (!keep || body.dataset.list !== list.join()) {
        body.dataset.list = list.join();
        body.innerHTML = list.map(([key, name]) => group(key, name)).join("");
      }
      body.scrollTop = top;
      queue = [];
      body.querySelectorAll<HTMLElement>("[data-k]").forEach((b) => {
        const k = b.dataset.k as keyof Look,
          v = b.dataset.v!,
          on = look[k] === v;
        b.setAttribute("aria-checked", String(on));
        b.tabIndex = on ? 0 : -1;
        const c = b.querySelector("canvas");
        if (!c) return;
        const s = { ...look, [k]: v };
        if (k === "ear") s.species = "beast";
        if (["hair", "eyes", "beard"].includes(k)) s.hat = "none";
        const near = !["outfit"].includes(k),
          key = encode(s) + near;
        if (c.dataset.key !== key) queue.push({ c, s, near, key, k });
      });
      if (held?.k) body.querySelector<HTMLElement>(`[data-k="${held.k}"][data-v="${held.v}"]`)?.focus({ preventScroll: true });
    }
    function choose(next: Look, note = true) {
      if (leaving || encode(next) === encode(look)) return;
      if (note) {
        past.push(look);
        if (past.length > 50) past.shift();
      }
      look = next;
      undo.disabled = !past.length;
      hop = clock;
      dress();
      panel(true);
    }
    $("tabs").innerHTML = Object.entries(TABS)
      .map(([k, [l, d]]) => `<button type="button" role="tab" id="tab-${k}" aria-controls="body" data-tab="${k}">${icon(d)}${l}</button>`)
      .join("");
    $("tabs").addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-tab]");
      if (b) {
        tab = b.dataset.tab as Tab;
        panel();
      }
    });
    $("body").addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-k]");
      if (b) choose({ ...look, [b.dataset.k!]: b.dataset.v });
    });
    // 矢印キーで隣の選択肢・隣の見出しへ
    dialog.addEventListener("keydown", (e) => {
      e.stopPropagation();
      const n = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key],
        a = document.activeElement as HTMLElement;
      if (!n) return;
      if (a === canvas) {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") return;
        e.preventDefault();
        turn += n * 0.25;
        return;
      }
      if (!a?.dataset?.tab && !a?.dataset?.k) return;
      const l = [...a.parentElement!.children] as HTMLElement[],
        b = l[(l.indexOf(a) + n + l.length) % l.length]!;
      e.preventDefault();
      b.focus();
      b.click();
    });
    $("undo").onclick = () => {
      if (leaving) return;
      const p = past.pop();
      if (p) choose(p, false);
      undo.disabled = !past.length;
    };
    $("wave").onclick = () => {
      waveAt = clock;
      turn = 0;
    };
    $("dice").onclick = () => choose(random(Math.random));
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    function cancel() {
      if (leavable && !leaving) finish();
    }
    $("cancel").onclick = cancel;
    dialog.oncancel = (e) => {
      e.preventDefault();
      cancel();
    };
    // 画面を触る前の Escape や、続けて押した Escape では、ブラウザは cancel を断らせずに閉じる。
    dialog.onclose = () => {
      if (!leavable || leaving) dialog.showModal();
      else finish();
    };
    go.onclick = async () => {
      if (leaving) return;
      leaving = go.disabled = true;
      const error = dialog.querySelector<HTMLElement>("[role=alert]")!;
      error.textContent = "";
      try {
        const chosen = encode(look);
        const response = await fetch("/auth/me/look", {
          method: "POST",
          signal: AbortSignal.timeout(15000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ look: chosen }),
        });
        if (response.status === 401) {
          // ログインが切れている。読み直すと、ログインの画面に戻る。
          rememberVisit(false);
          location.reload();
          return;
        }
        if (!response.ok || (await response.json()).look !== chosen) throw new Error();
        waveAt = clock;
        turn = 0;
        if (first && !calm) await new Promise((resolve) => setTimeout(resolve, 900));
        finish();
      } catch {
        error.textContent = first
          ? "姿を保存できません。もう一度押すか、「あとで選ぶ」で町に入ってください"
          : "姿を保存できません。もう一度押してください";
        leaving = go.disabled = false;
        // 保存できない間も、町には入れるようにする。次に開いたときに、また選べる。
        leavable = true;
        $("cancel").hidden = false;
        go.focus();
      }
    };
    let dragX = 0,
      dragging: number | undefined;
    canvas.addEventListener("pointerdown", (e) => {
      if (dragging !== undefined || e.button !== 0) return;
      dragging = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      dragX = e.clientX;
    });
    canvas.addEventListener("lostpointercapture", (e) => {
      if (e.pointerId === dragging) dragging = undefined;
    });
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerId !== dragging) return;
      turn += (e.clientX - dragX) * 0.012;
      dragX = e.clientX;
    });

    const cam = { y: 18, tall: 52 },
      tip = new THREE.Vector3();
    function frame(now: number) {
      clock = now / 1000;
      const t = calm ? 0.8 : clock,
        w = innerWidth,
        h = innerHeight,
        r = Math.min(devicePixelRatio, 2);
      if (canvas.width !== Math.floor(w * r) || canvas.height !== Math.floor(h * r)) {
        renderer.setPixelRatio(r);
        renderer.setSize(w, h, false);
      }
      // 欄に隠れない四角を求め、その中へ人を収める
      const p = $("panel").getBoundingClientRect(),
        wide = p.left > w * 0.3,
        W = wide ? p.left : w,
        H = wide ? h : p.top,
        near = TABS[tab][2] === "head";
      const goal = near ? { y: 29, tall: 33 } : { y: 18.5, tall: 47 },
        k = calm ? 1 : 0.12;
      cam.y += (goal.y - cam.y) * k;
      cam.tall += (goal.tall - cam.tall) * k;
      const pad = 1.32,
        tan = Math.tan((camera.fov * Math.PI) / 360),
        d = Math.max((cam.tall * pad) / 2 / tan, (cam.tall * 0.72) / 2 / (tan * (W / H)));
      camera.aspect = W / H;
      camera.position.set(0, cam.y + d * 0.1, d);
      camera.lookAt(0, cam.y + cam.tall * 0.06, 0);
      camera.setViewOffset(W, H, 0, 0, w, h);

      const wave = clock - waveAt < 2.6,
        j = clock - hop,
        y = !calm && j < 0.32 ? Math.sin((j / 0.32) * Math.PI) * 2.6 : 0;
      pose(me.joints, wave ? "wave" : "idle", t, 0);
      me.root.position.y = y;
      me.root.rotation.y = turn;
      if (!calm) tick(t);
      const q = queue.shift();
      if (q?.c.isConnected) {
        shoot(q);
        q.c.dataset.key = q.key;
      }
      renderer.render(scene, camera);
      tip
        .set(0, look.species === "beast" && look.ear !== "dog" ? 43 : ["none", "goggles", "circlet"].includes(look.hat) ? 37 : 39, 0)
        .project(camera);
      const g = $("tag");
      g.style.maxWidth = Math.max(0, W - 24) + "px";
      g.style.transform = `translate(${Math.round(((tip.x + 1) / 2) * w - g.offsetWidth / 2)}px,${Math.max($("top").getBoundingClientRect().bottom + 4, Math.round(((1 - tip.y) / 2) * h - g.offsetHeight))}px)`;
    }

    document.body.append(dialog);
    dress();
    panel();
    dialog.showModal();
    frame(performance.now());
    if (first) window.loading.end();
    renderer.setAnimationLoop(frame);
    await done;
    if (first && !calm) {
      // 白い幕を挟まず、甲板の下に船の読み込み画面を出してから切り替える。
      window.loading.show();
      dialog.classList.add("departing");
      await Promise.allSettled(dialog.getAnimations().map(animation => animation.finished));
    }
  } finally {
    if (first) {
      window.loading.show();
      window.loading.set(PROGRESS.loaded);
    }
    dialog.onclose = null;
    dialog.close();
    dialog.remove();
    const materials = new Set<THREE.Material>([material]);
    for (const root of [scene, booth])
      root.traverse((o) => {
        if (o instanceof THREE.DirectionalLight) o.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          materials.add(o.material);
        }
      });
    materials.forEach((m) => m.dispose());
    for (const r of renderers) {
      r.setAnimationLoop(null);
      r.dispose();
      r.forceContextLoss();
    }
  }
}
