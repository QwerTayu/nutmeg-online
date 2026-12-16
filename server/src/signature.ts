const SIGNATURE = /^sha256=([0-9a-f]{64})$/i;

export async function verifyGithubSignature({
  secret,
  body,
  signature,
}: {
  secret: string;
  body: Uint8Array<ArrayBuffer>;
  signature: string | null;
}): Promise<boolean> {
  const hex = signature?.match(SIGNATURE)?.[1];
  if (!secret || hex === undefined) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, hexToBytes(hex), body);
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
