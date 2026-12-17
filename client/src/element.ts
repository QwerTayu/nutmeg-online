// index.html に置いた要素を、id と種類で取る。なければ投げる。
export function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`index.html に #${id} がない`);
  return found;
}
