import type { Workshop } from "@nutmeg/shared";

// 段階 22 より前に保存した工房には人数がない。そのまま地図を作ると机の数を決められず、町が立ち上がらない。
export function storedWorkshops(raw: readonly Partial<Workshop>[] | undefined): Workshop[] {
  return (raw ?? []).map(shop => ({ ...shop, members: Number.isSafeInteger(shop.members) && shop.members! >= 0 ? shop.members! : 0 }) as Workshop);
}
