import { panorama } from "./panorama";
import { DAYLIGHT, PALETTE, TOWN, withBuildings, workshopAt } from "@nutmeg/shared";
import { Color, DirectionalLight, Fog, HemisphereLight, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { TownWorld, groundwork } from "../town3d-world/world";
import { controls } from "./controls";
import { lookout } from "./lookout";
import { picture } from "./picture";

// 開発用の lookout.html からだけ読む。撮影時は船や鴎の時刻も固定する。
const options = new URLSearchParams(location.search);
const down = () => location.assign("/");
let last = performance.now();
function animate(frame: (ms: number) => void) {
  function tick(now: number) {
    frame(Math.max(0, now - last));
    last = now;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

async function preview() {
  const day = DAYLIGHT.day;
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  document.body.append(renderer.domElement);
  const scene = new Scene(),
    camera = new PerspectiveCamera(40, 1, 2, 9000);
  scene.background = new Color(day.mid);
  scene.fog = new Fog(new Color(day.low).lerp(new Color(day.mid), 0.45), day.near, day.far);
  const key = new DirectionalLight(day.keyC, day.key);
  key.position.set(...day.sun);
  scene.add(new HemisphereLight(day.skyC, day.gnd, day.hemi), key);
  const ground = groundwork(),
    world = new TownWorld(scene, renderer, key, ground);
  const colors = ["jade", "roof-base", "water-base", "violet", "accent-gold", "grass-base", "blossom", "lamp", "azure"] as const;
  const shops = ["青葉", "灯", "波", "森", "空", "風", "星", "雪", "花"].map((name, i) =>
    workshopAt({ name, plot: i + 1, kind: i % 3 === 0 ? "TM" : "PJ", members: 4, color: PALETTE[colors[i]!] }, (i % 3) * 10),
  );
  world.showBelfry(5);
  world.sync(withBuildings(TOWN, 5, shops), shops);
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
  }
  resize();
  const view = lookout(scene, camera, world, ground.builder);
  await view.ready;
  while (!world.built) await new Promise((resolve) => setTimeout(resolve, 30));
  function render(seconds: number) {
    world.frame(camera, undefined, seconds);
    renderer.render(scene, camera);
  }
  render(0.5);
  let fixed = options.has("still");
  const ui = fixed ? undefined : controls(renderer.domElement, () => camera.fov / innerHeight, down);
  function draw(yaw: number, pitch = 5) {
    fixed = true;
    view.frame({ yaw, pitch });
    render(0);
    const { calls, triangles } = renderer.info.render;
    return { calls, triangles };
  }
  draw(180);
  if (ui) {
    fixed = false;
    window.addEventListener("resize", resize);
    animate((ms) => {
      if (fixed) return;
      view.frame(ui.frame(ms));
      render(ms / 1000);
    });
  }
  Object.assign(window, {
    lookout: {
      draw,
      picture: () =>
        panorama(renderer, (yaw) => {
          camera.aspect = 0.5;
          view.frame({ yaw, pitch: 0 });
          camera.fov = 90;
          camera.updateProjectionMatrix();
          render(0);
        }),
    },
  });
}

if (options.has("flat")) animate(picture(document.body, down).frame);
else void preview();
