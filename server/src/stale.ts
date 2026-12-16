import { STALE_AFTER_MS } from "@nutmeg/shared";

// 黙って死んだとみなす socket か。最後に ping を受けてから（まだ受けていなければ、つないでから）STALE_AFTER_MS より長くたったもの。
export function isStale({ acceptedAt, lastPingAt, now }: { acceptedAt: number; lastPingAt: number | null; now: number }): boolean {
  return now - (lastPingAt ?? acceptedAt) > STALE_AFTER_MS;
}
