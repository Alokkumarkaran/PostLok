import crypto from "node:crypto";

const ENCRYPTED_PREFIX = "enc:v1:";
const MASTER_SALT = "postlok-cred-vault-v1";

let cachedMasterKey: Buffer | null = null;
let cachedKeyFingerprint = "";

function deriveMasterKey(): Buffer {
  const dedicated = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  const compositeSeed = dedicated
    ? `dedicated:${dedicated}`
    : [
        process.env.ENCRYPTION_SECRET?.trim() || "",
        process.env.AUTH_JWT_SECRET?.trim() || "",
        process.env.GEMINI_API_KEY?.trim() || "",
        process.env.MONGODB_URI?.trim() || "postlok-local-vault",
      ].join("|");

  if (cachedMasterKey && cachedKeyFingerprint === compositeSeed) {
    return cachedMasterKey;
  }

  let key: Buffer;
  if (dedicated && /^[0-9a-f]{64}$/i.test(dedicated)) {
    key = Buffer.from(dedicated, "hex");
  } else if (dedicated) {
    const asB64 = Buffer.from(dedicated, "base64");
    key =
      asB64.length === 32
        ? asB64
        : crypto.scryptSync(dedicated, MASTER_SALT, 32);
  } else {
    key = crypto.scryptSync(compositeSeed, MASTER_SALT, 32);
  }

  cachedMasterKey = key;
  cachedKeyFingerprint = compositeSeed;
  return key;
}

export function isEncryptedSecret(value?: string | null): boolean {
  return typeof value === "string" && value.startsWith(ENCRYPTED_PREFIX);
}

/**
 * Encrypts a credential field at rest using AES-256-GCM with per-value 96-bit CSPRNG IV
 * and field-bound AAD so ciphertext cannot be swapped across fields.
 */
export function encryptSecret(plaintext?: string | null, aad = "default"): string {
  const clean = (plaintext || "").trim();
  if (!clean) return "";
  if (clean.startsWith(ENCRYPTED_PREFIX)) return clean;

  const key = deriveMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));

  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts an `enc:v1:` credential in server memory ONLY (or returns legacy plaintext
 * transparently if an unmigrated record still exists in MongoDB).
 */
export function decryptSecret(stored?: string | null, aad = "default"): string {
  const raw = (stored || "").trim();
  if (!raw) return "";
  if (!raw.startsWith(ENCRYPTED_PREFIX)) {
    return raw;
  }

  try {
    const payload = raw.slice(ENCRYPTED_PREFIX.length);
    const parts = payload.split(":");
    if (parts.length !== 3) return "";

    const [ivB64, tagB64, cipherB64] = parts;
    const iv = Buffer.from(ivB64, "base64");
    const tag = Buffer.from(tagB64, "base64");
    const ciphertext = Buffer.from(cipherB64, "base64");

    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
      return "";
    }

    const key = deriveMasterKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8").trim();
  } catch {
    return "";
  }
}

export const CREDENTIAL_AADS = {
  fbPageId: "account-collection:fb:pageId",
  fbToken: "account-collection:fb:pageAccessToken",
  igAccountId: "account-collection:ig:accountId",
  igToken: "account-collection:ig:accessToken",
  ytClientId: "account-collection:yt:clientId",
  ytClientSecret: "account-collection:yt:clientSecret",
  ytRefreshToken: "account-collection:yt:refreshToken",
} as const;
