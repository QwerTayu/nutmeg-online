import { element } from "./element";

type Settings = {
  publicKey?: string;
  members: { id: string; name: string }[];
  selected: string[] | null;
  start: number;
  end: number;
};
const input = element("push-on", HTMLInputElement);
const note = element("push-note", HTMLParagraphElement);
const open = element("push-open", HTMLButtonElement);
const sheet = element("push-sheet", HTMLDialogElement);
const all = element("push-all", HTMLInputElement);
const some = element("push-some", HTMLInputElement);
const list = element("push-members", HTMLDivElement);
const start = element("push-start", HTMLSelectElement);
const end = element("push-end", HTMLSelectElement);
const done = element("push-close", HTMLButtonElement);
const error = element("push-error", HTMLParagraphElement);
const failed = "通知の設定ができませんでした。もう一度試してください";
let settings: Settings;

async function api(method: string, data?: unknown) {
  const response = await fetch("/auth/me/push", {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error(failed);
  return response;
}

export function preparePush() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  let reason = "";
  if (ios && !matchMedia("(display-mode: standalone)").matches) reason = "ホーム画面に追加すると通知を受け取れます";
  else if (!("Notification" in window && "serviceWorker" in navigator && "PushManager" in window)) reason = "このブラウザでは通知を受け取れません";
  else if (Notification.permission === "denied") reason = "ブラウザの設定から通知を許可し直してください";
  element("push-label", HTMLLabelElement).hidden = Boolean(reason);
  note.textContent = reason || "アプリを閉じているときに知らせます。誰が来たら知らせるかと時間帯は、あとでメニューから変えられます。";
  return !reason;
}

async function manager() {
  await navigator.serviceWorker.register("/sw.js");
  return (await navigator.serviceWorker.ready).pushManager;
}

async function subscribe() {
  if (await Notification.requestPermission() !== "granted") throw new Error(failed);
  settings = await (await api("GET")).json();
  if (!settings.publicKey) throw new Error(failed);
  const push = await manager();
  const sub = await push.subscribe({ userVisibleOnly: true, applicationServerKey: settings.publicKey });
  await api("POST", sub);
}

export async function welcomePush() {
  if (!input.checked) return true;
  input.disabled = true;
  try {
    await subscribe();
    return true;
  } catch {
    input.checked = false;
    if (preparePush()) note.textContent = failed;
    note.scrollIntoView({ block: "nearest" });
    return false;
  } finally {
    input.disabled = false;
  }
}

function summary() {
  open.disabled = !input.checked;
  const { selected, start, end } = settings;
  const who = selected ? "選んだ " + selected.length + " 人" : "全員";
  note.textContent = input.checked ? `${who}・${start}:00〜${end}:00` : "オフ";
}

let busy = false;
export async function loadPush() {
  if (busy) return;
  input.onchange = toggle;
  open.hidden = !preparePush();
  if (open.hidden) return;
  busy = input.disabled = open.disabled = true;
  note.textContent = "読み込み中…";
  try {
    settings = await (await api("GET")).json();
    const sub = Notification.permission === "granted" && await (await manager()).getSubscription();
    input.checked = Boolean(sub && await (await api("POST", { check: true, ...sub.toJSON() })).json());
    summary();
  } catch {
    note.textContent = failed;
  } finally {
    busy = input.disabled = false;
  }
}

async function toggle() {
  busy = input.disabled = open.disabled = true;
  try {
    if (input.checked) await subscribe();
    else {
      const sub = await (await manager()).getSubscription();
      if (sub) {
        await api("DELETE", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
    }
    summary();
  } catch {
    input.checked = !input.checked;
    if (preparePush()) note.textContent = failed;
    else open.hidden = true;
  } finally {
    busy = input.disabled = false;
  }
}

for (const select of [start, end]) {
  for (let h = 0; h < 24; h++) select.add(new Option(h + ":00", String(h)));
}
all.onchange = some.onchange = () => { list.hidden = all.checked; };
open.onclick = () => {
  error.textContent = "";
  all.checked = list.hidden = settings.selected === null;
  some.checked = !all.checked;
  list.replaceChildren(...settings.members.map(member => {
    const label = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.value = member.id;
    check.checked = settings.selected?.includes(member.id) ?? false;
    label.append(check, member.name);
    return label;
  }));
  start.value = String(settings.start);
  end.value = String(settings.end);
  sheet.showModal();
};
done.onclick = async () => {
  const selected = all.checked ? null : Array.from(list.querySelectorAll<HTMLInputElement>(":checked"), item => item.value);
  const next = { selected, start: Number(start.value), end: Number(end.value) };
  if (next.start === settings.start && next.end === settings.end &&
      JSON.stringify(selected) === JSON.stringify(settings.selected)) {
    sheet.close();
    return;
  }
  done.disabled = true;
  try {
    await api("PUT", next);
    Object.assign(settings, next);
    summary();
    sheet.close();
  } catch {
    error.textContent = failed;
    error.scrollIntoView({ block: "nearest" });
  } finally {
    done.disabled = false;
  }
};
