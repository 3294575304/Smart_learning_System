import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function key() {
  const value = process.env.INITIAL_CREDENTIAL_KEY;
  return value && /^[0-9a-f]{64}$/i.test(value)
    ? Buffer.from(value, "hex")
    : null;
}

export function initialReceipt(password: string, hash: string) {
  const secret = key();
  if (!secret) return undefined;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(hash));
  const encrypted = Buffer.concat([
    cipher.update(password, "utf8"),
    cipher.final(),
  ]);
  return {
    create: {
      envelope: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
        "base64",
      ),
    },
  };
}

export function openReceipt(envelope: string, hash: string) {
  const secret = key();
  if (!secret) return null;
  try {
    const bytes = Buffer.from(envelope, "base64");
    const cipher = createDecipheriv(
      "aes-256-gcm",
      secret,
      bytes.subarray(0, 12),
    );
    cipher.setAAD(Buffer.from(hash));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([
      cipher.update(bytes.subarray(28)),
      cipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
