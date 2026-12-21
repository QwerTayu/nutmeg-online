import type { StampId } from "@nutmeg/shared";

export const STAMP_LICENSE_URL = "/stamps/LICENSE-GRAPHICS.txt";

export function stampUrl(id: StampId): string {
  return `/stamps/${id}.svg`;
}

export function stampTextureKey(id: StampId): string {
  return `stamp:${id}`;
}
