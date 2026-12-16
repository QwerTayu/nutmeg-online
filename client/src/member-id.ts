import { parseMemberId } from "@nutmeg/shared";

const ID_KEY = "nutmeg-online:id";

// 段階 1 の GitHub のログインまでの仮の本人。初めて開いたときに作って保存し、名前を変えても同じ ID でつなぐ。
export function savedMemberId(storage: Pick<Storage, "getItem" | "setItem">): string {
  const saved = parseMemberId(storage.getItem(ID_KEY));
  if (saved !== null) return saved;
  const id = randomUuid();
  storage.setItem(ID_KEY, id);
  return id;
}

// crypto.randomUUID は https と localhost でしか使えない。スマホは http://<Mac の IP>:5173 で開くので、getRandomValues から作る。
function randomUuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = 0x40 | ((bytes[6] ?? 0) & 0x0f);
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
