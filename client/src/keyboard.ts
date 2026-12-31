// iPhone は、画面のキーボードを出しても画面の大きさを変えず、打つ欄が見えるまで画面全体を上へずらす。
// 上の欄と自分が画面の外に出てしまうので、キーボードが出ている間は、body を、キーボードに隠れず見えている範囲に合わせる（panels.css の [data-keyboard]）。

type View = Pick<VisualViewport, "height" | "pageTop" | "scale">;
export type Shown = { readonly top: number; readonly height: number };

// キーボードに隠れずに見えている範囲（CSS px）。キーボードが出ていなければ undefined。
// full はキーボードがないときの画面の高さ。typing は、打つ欄にフォーカスがあるか。指で広げて見ているときも見える高さは減るが、キーボードではない。
export function shownAbove(view: View, full: number, typing: boolean): Shown | undefined {
  if (!typing || Math.abs(view.scale - 1) > 0.01 || full - view.height < 1) return undefined;
  return { top: view.pageTop, height: view.height };
}

export function watchKeyboard(): void {
  const view = window.visualViewport;
  if (!view) return;
  const { body, documentElement: root } = document;
  let last: Shown | undefined;
  const fit = () => {
    // clientHeight は、iPhone でもキーボードで変わらない（innerHeight は変わることがある）。
    const shown = shownAbove(view, root.clientHeight, document.activeElement?.id === "say");
    if (shown?.top === last?.top && shown?.height === last?.height) return;
    body.toggleAttribute("data-keyboard", shown !== undefined);
    body.style.setProperty("--shown-top", `${shown?.top ?? 0}px`);
    body.style.setProperty("--shown-height", `${shown?.height ?? 0}px`);
    // 閉じたあとに、ずれが残らないようにする。
    if (shown === undefined) window.scrollTo(0, 0);
    last = shown;
    // 町の canvas と、欄に隠れる高さを、新しい大きさで測り直させる。
    window.dispatchEvent(new Event("resize"));
  };
  view.addEventListener("resize", fit);
  view.addEventListener("scroll", fit);
  for (const type of ["focusin", "focusout"]) document.addEventListener(type, () => requestAnimationFrame(fit));
  // キーボードの上の狭い所には、一覧やパレットが収まらない。開くボタンを押したら、先にキーボードを閉じる。
  document.addEventListener("click", ({ target }) => {
    if (last && target instanceof Element && target.closest("[aria-expanded]")) (document.activeElement as HTMLElement | null)?.blur();
  }, { capture: true });
}
