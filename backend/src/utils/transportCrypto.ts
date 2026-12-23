import crypto from "node:crypto";

export interface EncryptedCredentialsEnvelope {
  v: 1;
  keyId: string;
  wrappedKey: string; // base64 RSA-OAEP(SHA-256) wrapped 32-byte AES-GCM key
  iv: string; // base64 12-byte GCM IV
  ciphertext: string; // base64 AES-256-GCM ciphertext || 16-byte tag
}

export interface DecryptedCredentialsBundle {
  facebook?: {
    pageId?: string;
    pageAccessToken?: string;
    clearToken?: boolean;
  };
  instagram?: {
    accountId?: string;
    accessToken?: string;
    clearToken?: boolean;
  };
  youtube?: {
    clientId?: string;
    clientSecret?: string;
    refreshToken?: string;
    clearClientSecret?: boolean;
    clearRefreshToken?: boolean;
    privacyStatus?: "public" | "unlisted" | "private";
    categoryId?: string;
  };
}

export class TransportKeyMismatchError extends Error {
  constructor(
    message = "Encryption transport key expired after server restart. Please retry."
  ) {
    super(message);
    this.name = "TransportKeyMismatchError";
  }
}

interface TransportKeyState {
  keyId: string;
  publicKeySpkiB64: string;
  privateKeyPem: string;
}

declare global {
  var _postLokTransportKeys: TransportKeyState | undefined;
}

function getOrCreateTransportKeys(): TransportKeyState {
  if (global._postLokTransportKeys) {
    return global._postLokTransportKeys;
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const state: TransportKeyState = {
    keyId: crypto.randomBytes(8).toString("hex"),
    publicKeySpkiB64: Buffer.from(publicKey).toString("base64"),
    privateKeyPem: privateKey,
  };

  global._postLokTransportKeys = state;
  return state;
}

export function getTransportPublicKeyInfo(): {
  keyId: string;
  algorithm: "RSA-OAEP-256+AES-256-GCM";
  publicKeySpkiB64: string;
} {
  const keys = getOrCreateTransportKeys();
  return {
    keyId: keys.keyId,
    algorithm: "RSA-OAEP-256+AES-256-GCM",
    publicKeySpkiB64: keys.publicKeySpkiB64,
  };
}

/**
 * Unwraps a browser WebCrypto RSA-OAEP + AES-256-GCM credential envelope strictly in server memory.
 */
export function decryptCredentialsEnvelope(
  envelope: EncryptedCredentialsEnvelope
): DecryptedCredentialsBundle {
  if (!envelope || envelope.v !== 1) {
    throw new Error("Unsupported encrypted credential envelope version.");
  }

  const keys = getOrCreateTransportKeys();
  if (envelope.keyId !== keys.keyId) {
    throw new TransportKeyMismatchError();
  }

  const wrappedKeyBuf = Buffer.from(envelope.wrappedKey || "", "base64");
  const ivBuf = Buffer.from(envelope.iv || "", "base64");
  const combinedCipherBuf = Buffer.from(envelope.ciphertext || "", "base64");

  if (ivBuf.length !== 12 || combinedCipherBuf.length <= 16) {
    throw new Error("Malformed encrypted credential payload.");
  }

  const aesKey = crypto.privateDecrypt(
    {
      key: keys.privateKeyPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    wrappedKeyBuf
  );

  try {
    if (aesKey.length !== 32) {
      throw new Error("Invalid ephemeral AES-256 key length.");
    }

    const ciphertext = combinedCipherBuf.subarray(0, combinedCipherBuf.length - 16);
    const authTag = combinedCipherBuf.subarray(combinedCipherBuf.length - 16);

    const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, ivBuf);
    decipher.setAAD(Buffer.from("postlok-creds-v1", "utf8"));
    decipher.setAuthTag(authTag);

    const plainBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(plainBuf.toString("utf8")) as DecryptedCredentialsBundle;
    return parsed || {};
  } finally {
    aesKey.fill(0);
  }
}
