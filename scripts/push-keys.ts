import { generateKeyPairSync } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const file = new URL("../server/.dev.vars", import.meta.url);
if (existsSync(file) && /^VAPID_/m.test(readFileSync(file, "utf8"))) throw new Error("VAPID は設定済みです");
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const { x, y } = publicKey.export({ format: "jwk" });
const raw = Buffer.concat([Buffer.of(4), Buffer.from(x!, "base64url"), Buffer.from(y!, "base64url")]);
const secret = privateKey.export({ format: "der", type: "pkcs8" });
appendFileSync(file, `\nVAPID_PUBLIC_KEY=${raw.toString("base64url")}
VAPID_PRIVATE_KEY=${secret.toString("base64url")}
VAPID_SUBJECT=mailto:octocat@example.com
`, { mode: 0o600 });
