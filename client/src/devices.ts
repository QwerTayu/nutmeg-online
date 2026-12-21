import { element } from "./element";

export function available(id: string, devices: readonly { deviceId: string }[]) {
  return devices.some(d => d.deviceId === id) ? id : "";
}

export function bindDevices(kind: "mic" | "speaker", change: (id: string) => void, signal?: AbortSignal) {
  const input = kind === "mic";
  const key = input ? "micDevice" : "speakerDevice";
  const choose = element(kind + "-choose", HTMLButtonElement);
  const panel = element(kind + "-panel", HTMLDivElement);
  const list = element(kind + "-devices", HTMLDivElement);
  const media = navigator.mediaDevices;
  const open = (show: boolean) => {
    panel.hidden = !show;
    choose.setAttribute("aria-expanded", String(show));
  };
  const select = (id: string) => {
    localStorage[key] = id;
    change(id);
  };
  async function refresh() {
    if (!input && !("setSinkId" in AudioContext.prototype)) {
      list.textContent = /iPhone/.test(navigator.userAgent)
        ? "iPhone では、ここで選べません。コントロールセンターの音の出し先で切り替えます。"
        : "ここでは選べません。端末の設定で音の出し先を切り替えます。";
      return;
    }
    const all = await media?.enumerateDevices().catch(() => []);
    if (signal?.aborted) return;
    const devices = all?.filter(d => d.kind === (input ? "audioinput" : "audiooutput") && d.label && d.deviceId);
    if (!devices?.length) {
      list.textContent = "マイクを許可すると選べます";
      return;
    }
    const saved = localStorage[key] || "";
    const id = available(saved, devices);
    if (saved !== id) select(id);
    list.replaceChildren();
    for (const d of [{ deviceId: "", label: "既定" }, ...devices]) {
      const label = document.createElement("label");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = key;
      radio.checked = id === d.deviceId;
      radio.value = d.deviceId;
      radio.onchange = () => select(d.deviceId);
      label.append(radio, d.label);
      list.append(label);
    }
  }
  choose.onclick = () => {
    open(!!panel.hidden);
    if (!panel.hidden) void refresh();
  };
  document.addEventListener("click", e => {
    if (e.target instanceof Node && !panel.contains(e.target) && !choose.contains(e.target)) open(false);
  }, signal ? { signal } : {});
  media?.addEventListener("devicechange", refresh, signal ? { signal } : {});
  void refresh();
}

export async function microphone() {
  const id = localStorage.micDevice;
  if (id) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id } } });
    } catch (error) {
      if (!(error instanceof DOMException && ["OverconstrainedError", "NotFoundError"].includes(error.name))) throw error;
      if (localStorage.micDevice === id) localStorage.micDevice = "";
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio: true });
}
