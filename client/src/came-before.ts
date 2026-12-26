// この端末で、前に 3D の町に入ったか。
// ログインしているかは、/auth/me の返事が来るまで分からない。この印がある人にだけ、返事を待つ間に、3D のファイルを読み始め（main.ts）、船の画面を出す（client/loading/）。
// ログアウトしたときと、/auth/me が 401 のときに消すので、ログインしていない人が 3D のファイルを読むのは、ログインの期限が切れたあとの 1 回だけになる。
export const CAME_KEY = "nutmeg-online:came-to-town3d";

export const cameBefore = (): boolean => localStorage.getItem(CAME_KEY) !== null;

export function rememberVisit(came: boolean): void {
  if (came) localStorage.setItem(CAME_KEY, "1");
  else localStorage.removeItem(CAME_KEY);
}

// メニューの「2D の町で開く」を選んだ端末。3D が重い端末で、次に開いたときも 2D の町を出す。
const FLAT_KEY = "nutmeg-online:flat-town";

export const choseFlat = (): boolean => localStorage.getItem(FLAT_KEY) !== null;

export function chooseFlat(flat: boolean): void {
  if (flat) localStorage.setItem(FLAT_KEY, "1");
  else localStorage.removeItem(FLAT_KEY);
}
