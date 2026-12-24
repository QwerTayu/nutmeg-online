// 空・海・光・灯り。時刻は 4 つで、色と光の向きだけを替える（形は作り直さない）。
import * as THREE from "three";
import { lamps } from "./grid.js";

export const TIMES = {
  morning: { top: "#6fa9d6", mid: "#c9dbe0", low: "#ffe2c4", sun: [0.82, 0.42, 0.5], sunC: "#fff3d6", key: 2.7, keyC: "#ffdcae", hemi: 1.55, skyC: "#c9dcff", gnd: "#a5806c", rim: 0.45, rimC: "#a8c8ff", pane: 0.12, lamp: 0.25, sea: ["#58a5bd", "#9adbd6"], near: 500, far: 4200 },
  day: { top: "#3f8fc9", mid: "#8cc8e0", low: "#d3eef0", sun: [-0.52, 0.78, 0.62], sunC: "#fffbe8", key: 3.1, keyC: "#ffefcf", hemi: 1.75, skyC: "#cfe6ff", gnd: "#a08672", rim: 0.5, rimC: "#9fd0ff", pane: 0, lamp: 0, sea: ["#3f8db5", "#7fd6d2"], near: 700, far: 5200 },
  dusk: { top: "#4f6aa8", mid: "#e39a86", low: "#ffc58a", sun: [-0.86, 0.3, 0.5], sunC: "#ffe0a0", key: 2.7, keyC: "#ff9d5c", hemi: 1.25, skyC: "#b3b4e6", gnd: "#8a5a4e", rim: 0.55, rimC: "#8fa4ff", pane: 0.75, lamp: 0.8, sea: ["#3d6b98", "#7fb0b4"], near: 450, far: 3800 },
  night: { top: "#0e1430", mid: "#25335f", low: "#4a5f8e", sun: [0.5, 0.66, 0.5], sunC: "#e8efff", key: 1.15, keyC: "#9db9ff", hemi: 0.95, skyC: "#8ba3e6", gnd: "#2d2b4a", rim: 0.4, rimC: "#5d86ff", pane: 1.15, lamp: 1, sea: ["#1d2f58", "#34588a"], near: 420, far: 3600 },
};

export function air(scene) {
  const u = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, sunC: { value: new THREE.Color() }, night: { value: 0 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(7000, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u,
    vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec3 d; uniform vec3 top, mid, low, sun, sunC; uniform float night;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
      void main(){ vec3 n = normalize(d); float y = max(n.y, 0.0);
        vec3 c = mix(low, mid, smoothstep(0.0, 0.16, y)); c = mix(c, top, smoothstep(0.1, 0.62, y));
        float a = max(dot(n, normalize(sun)), 0.0); c += sunC * (pow(a, 24.0) * 0.22 + pow(a, 5.0) * 0.12) * (1.0 - night * 0.6);
        c = mix(c, sunC, step(0.9992 - night * 0.0002, a));
        vec2 g = floor(vec2(atan(n.x, n.z) * 160.0, n.y * 190.0)); c += night * step(0.9965, h(g)) * smoothstep(0.08, 0.4, y) * vec3(0.8, 0.85, 1.0);
        gl_FragColor = vec4(c, 1.0); #include <colorspace_fragment>
      }`.replace("#include", "\n#include"),
  }));
  dome.frustumCulled = false; dome.renderOrder = -10; scene.add(dome);
  const hemi = new THREE.HemisphereLight("#fff", "#fff", 1), key = new THREE.DirectionalLight("#fff", 1), rim = new THREE.DirectionalLight("#fff", 1);
  key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.radius = 3; key.shadow.bias = -0.0004;
  rim.position.set(0.5, 0.5, -1); scene.add(hemi, key, key.target, rim);
  scene.fog = new THREE.Fog("#fff", 500, 4000);
  let look = TIMES.day, focus = new THREE.Vector3(), R = 300;
  const aim = () => {
    const s = new THREE.Vector3(...look.sun).normalize();
    key.target.position.copy(focus); key.position.copy(focus).addScaledVector(s, R * 3);
    Object.assign(key.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: R * 0.4, far: R * 6 }); key.shadow.camera.updateProjectionMatrix(); key.shadow.normalBias = 0.3 * Math.max(1, R / 220);
  };
  return {
    dome, key, hemi,
    set(k) {
      look = TIMES[k]; u.top.value.set(look.top); u.mid.value.set(look.mid); u.low.value.set(look.low); u.sun.value.set(...look.sun); u.sunC.value.set(look.sunC); u.night.value = k === "night" ? 1 : 0;
      scene.fog.color.set(look.low).lerp(new THREE.Color(look.mid), 0.45); scene.fog.near = look.near; scene.fog.far = look.far;
      hemi.color.set(look.skyC); hemi.groundColor.set(look.gnd); hemi.intensity = look.hemi; key.color.set(look.keyC); key.intensity = look.key; rim.color.set(look.rimC); rim.intensity = look.rim;
      lamps(look.pane); aim();
      scene.traverse(o => { o.userData.time?.(look, k); });
    },
    // 影を落とす範囲。見ている場所を中心に置く
    focus(v, r) { focus.copy(v); R = r; aim(); },
  };
}

// 海。3 ボクセルごとの升で色を決め、筋の波と、岸の泡を動かす。shore は岸からの距離の表
export function sea(shore, half) {
  const m = new THREE.MeshLambertMaterial({ color: "#fff" }), u = { t: { value: 0 }, deep: { value: new THREE.Color() }, pale: { value: new THREE.Color() }, sky: { value: new THREE.Color() }, shore: { value: shore }, half: { value: half } };
  m.onBeforeCompile = s => {
    for (const [k, v] of Object.entries(u)) s.uniforms["u_" + k] = v;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vW; uniform float u_t, u_half; uniform vec3 u_deep, u_pale, u_sky; uniform sampler2D u_shore;
      float hh(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      vec2 c = floor(vW.xz / 3.0); float far = length(vW - cameraPosition), fade = 1.0 - smoothstep(500.0, 1900.0, far);
      float dist = texture2D(u_shore, (c * 3.0 + u_half) / (2.0 * u_half)).r * 255.0;
      vec3 w = mix(u_pale, u_deep, floor(smoothstep(4.0, 150.0, dist) * 6.0) / 6.0);
      float row = c.y, slide = c.x + hh(vec2(row, 1.0)) * 90.0 + floor(u_t * (1.5 + hh(vec2(row, 2.0)) * 2.0));
      float k = hh(vec2(floor(slide / 7.0), row + 7.0 * floor(u_t * 0.4 + hh(vec2(row, 3.0)) * 5.0)));
      w = mix(w, mix(u_pale, vec3(1.0), 0.35), step(0.93, k) * 0.55 * fade); w = mix(w, u_deep * 0.82, step(k, 0.08) * 0.5 * fade);
      float lap = 5.0 + 2.5 * sin(u_t * 0.9 + (c.x + c.y) * 0.09) + 3.0 * hh(floor(c / 2.0));
      w = mix(w, vec3(0.96, 0.97, 0.94), step(dist, lap) * 0.75);
      float fr = pow(1.0 - clamp(normalize(cameraPosition - vW).y, 0.0, 1.0), 4.0); w = mix(w, u_sky, fr * 0.36);
      diffuseColor.rgb = w;`);
  };
  const p = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), m);
  p.rotation.x = -Math.PI / 2; p.receiveShadow = true;
  p.userData.time = l => { u.deep.value.set(l.sea[0]); u.pale.value.set(l.sea[1]); u.sky.value.set(l.low).lerp(new THREE.Color(l.mid), 0.4); };
  p.userData.tick = t => { u.t.value = t; };
  return p;
}

const radial = () => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.35, "rgba(255,255,255,.38)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };
// 灯りのにじみと、足元の光だまり。点光源を増やさずに、夕方と夜の明るさを出す
export function halos(points, { size = 70, pool = 70, floor = 0.6 } = {}) {
  const g = new THREE.Group(), map = radial(), add = { map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false };
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(points.flatMap(p => p.slice(0, 3)), 3));
  const dot = new THREE.Points(geo, new THREE.PointsMaterial({ ...add, size, color: "#ffb257" })); dot.frustumCulled = false;
  const flat = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...add, color: "#ff9a45", polygonOffset: true, polygonOffsetFactor: -2 }), points.length), m = new THREE.Matrix4();
  points.forEach(([x, , z, y = 0], i) => flat.setMatrixAt(i, m.makeScale(pool * 2, 1, pool * 2).setPosition(x, y + floor, z + 4))); flat.frustumCulled = false;
  g.add(dot, flat);
  g.userData.time = l => { g.visible = l.lamp > 0; dot.material.opacity = l.lamp * 0.75; flat.material.opacity = l.lamp * 0.5; };
  return g;
}
