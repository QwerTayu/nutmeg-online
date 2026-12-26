// 町が見えるまで出しておく、船の画面。JS のファイルを読む前から出すので、inline.ts が index.html に直に書き込む。
// 出し入れは window.loading でする（型と決まりは client/src/loading.ts）。
window.loading = (() => {
  const box = document.getElementById("loading"), words = box.querySelector("p");
  let over = true, late = false, done = 0, since = 0, timers = [];
  const later = (run, ms) => timers.push(setTimeout(run, ms));
  const stop = () => timers.splice(0).forEach(clearTimeout);
  const show = () => {
    if (!over || late) return;
    stop();
    [over, done, since] = [false, 0, performance.now()];
    box.style.setProperty("--p", 0);
    box.classList.toggle("calm", matchMedia("(prefers-reduced-motion: reduce)").matches);
    box.classList.remove("gone");
    words.textContent = "";
    box.hidden = false;
    // 読み上げる端末にも伝わるように、出したあとで書く。
    later(() => { words.textContent = "港へ向かっています"; }, %SHOW%);
    later(() => { late = true; end(); }, %LIMIT%);
  };
  const set = to => {
    if (!over && to > done) box.style.setProperty("--p", done = Math.min(1, to));
  };
  // 船がまだ出ていないほど早ければ、薄くせずにすぐ消す。
  const end = () => {
    if (over) return;
    set(1);
    over = true;
    stop();
    if (performance.now() - since < %SHOW%) { box.hidden = true; return; }
    box.classList.add("gone");
    later(() => { box.hidden = true; }, 600);
  };
  // 前に 3D の町に入った端末では、ログインの返事を待たずに出す（client/src/came-before.ts）。
  if (localStorage.getItem("%CAME%") !== null && new URLSearchParams(location.search).get("town3d") !== "0") show();
  return { show, set, end, get over() { return over; } };
})();
