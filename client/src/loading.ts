// 町が見えるまで出しておく、船の画面（client/loading/）。index.html に直に入っていて、JS のファイルを読む前から出る。
// 前に 3D の町に入った端末では開いてすぐ、ほかの端末ではログインしていると分かってから出す。どれも、いつ・何度呼んでもよい。
export type Loading = {
  // 出す。もう出ていれば何もしない。町が見えなくても、出してから 20 秒たったら開き、読み直すまではもう出さない。
  show(): void;
  // 進み具合（0〜1）。後戻りはしない。
  set(progress: number): void;
  // 開ける。
  end(): void;
  // 出ていないか、開け始めた。
  readonly over: boolean;
};

declare global {
  interface Window {
    readonly loading: Loading;
  }
}

// 町につながるまでの進み具合。このあとは、町の物を置けた割合で 1 まで進める（client/src/town3d.ts）。
export const PROGRESS = { loggedIn: 0.1, loaded: 0.25, entered: 0.32 } as const;
