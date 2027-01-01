import { arenaLevel } from "./arena";

// 左の階段を北へ 6 段、踊り場で折れて東へ 6 段。曲がり角と扉の前は平らにする。
export function belfryLevel(x: number, y: number): number {
  if (x < 0 || x >= 9 || y < 1 || y >= 8) return 0;
  if (y <= 2) return (6 + Math.max(0, Math.min(6, x - 1))) * 5;
  return x < 2 ? (8 - y) * 5 : 0;
}

export const roomLevels: Readonly<Record<string, ((x: number, y: number) => number) | undefined>> = {
  arena: arenaLevel, belfry: belfryLevel,
};
