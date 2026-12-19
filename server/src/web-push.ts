import type { Env } from "./env";

const subtle = crypto.subtle;
const text = (s: string) => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap(p => [...p]));
export const decode = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
export const encode = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const json = (value: unknown) => encode(text(JSON.stringify(value)));
const ecdh = { name: "ECDH", namedCurve: "P-256" };

async function hkdf(input: ArrayBuffer, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bits: number) {
  const key = await subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]);
  return subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bits);
}

export interface Device { endpoint: string; auth: string; p256dh: string }

export async function encrypt(device: Device, message: string, salt = crypto.getRandomValues(new Uint8Array(16)), pair?: CryptoKeyPair) {
  const sender = pair ?? await subtle.generateKey(ecdh, true, ["deriveBits"]) as CryptoKeyPair;
  const pub = new Uint8Array(await subtle.exportKey("raw", sender.publicKey) as ArrayBuffer);
  const ua = decode(device.p256dh);
  const receiver = await subtle.importKey("raw", ua, ecdh, false, []);
  const shared = await subtle.deriveBits({ ...ecdh, public: receiver } as SubtleCryptoDeriveKeyAlgorithm, sender.privateKey, 256);
  const ikm = await hkdf(shared, decode(device.auth), join(text("WebPush: info\0"), ua, pub), 256);
  const derive = (label: string, bits: number) => hkdf(ikm, salt, text("Content-Encoding: " + label + "\0"), bits);
  const key = await subtle.importKey("raw", await derive("aes128gcm", 128), "AES-GCM", false, ["encrypt"]);
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv: await derive("nonce", 96) }, key, join(text(message), Uint8Array.of(2)));
  return join(salt, Uint8Array.of(0, 0, 16, 0, pub.length), pub, new Uint8Array(ciphertext));
}

export async function deliver(env: Env, device: Device, message: string) {
  const aud = new URL(device.endpoint).origin;
  const claims = { aud, exp: Math.floor(Date.now() / 1000) + 3600, sub: env.VAPID_SUBJECT };
  const token = json({ typ: "JWT", alg: "ES256" }) + "." + json(claims);
  const key = await subtle.importKey("pkcs8", decode(env.VAPID_PRIVATE_KEY!), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text(token));
  const response = await fetch(device.endpoint, {
    method: "POST", redirect: "manual", body: await encrypt(device, message),
    headers: {
      Authorization: `vapid t=${token}.${encode(new Uint8Array(signature))}, k=${env.VAPID_PUBLIC_KEY}`,
      TTL: "60", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
    },
  });
  await response.body?.cancel();
  if ([404, 410].includes(response.status)) {
    await env.DB.prepare("DELETE FROM push_devices WHERE endpoint=? AND auth=?").bind(device.endpoint, device.auth).run();
  }
}
