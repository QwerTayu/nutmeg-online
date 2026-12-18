import type { MemberId } from "@nutmeg/shared";

export function avatarUrl(memberId: string): string | null {
  // scripts/dev-session.ts の freshMemberId は仮の人に 13 桁の数を使う。
  if (!/^[1-9]\d*$/.test(memberId) || memberId.length === 13) return null;
  return `https://avatars.githubusercontent.com/u/${memberId}?s=64`;
}

const icons = new Map<MemberId, Promise<HTMLCanvasElement | null>>();

export function avatarIcon(id: MemberId): Promise<HTMLCanvasElement | null> {
  const url = avatarUrl(id);
  if (!url) return Promise.resolve(null);
  const cached = icons.get(id);
  if (cached) return cached;
  const icon = loadIcon(url).catch(() => null);
  icons.set(id, icon);
  return icon;
}

async function loadIcon(url: string): Promise<HTMLCanvasElement | null> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.referrerPolicy = "no-referrer";
  image.src = url;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.arc(32, 32, 32, 0, Math.PI * 2);
  context.clip();
  context.drawImage(image, 0, 0, 64, 64);
  return canvas;
}
