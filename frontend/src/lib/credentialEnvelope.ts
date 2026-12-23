import { apiFetch } from "./apiClient";

export interface EncryptedCredentialsEnvelope {
  v: 1;
  keyId: string;
  wrappedKey: string;
  iv: string;
  ciphertext: string;
}

export interface CredentialTransportBundle {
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

interface TransportKeyPayload {
  keyId: string;
  algorithm: string;
  publicKeySpkiB64: string;
}

let cachedTransportKey: TransportKeyPayload | null = null;

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function fetchTransportPublicKey(
  forceRefresh = false
): Promise<TransportKeyPayload> {
  if (cachedTransportKey && !forceRefresh) {
    return cachedTransportKey;
  }

  const res = await apiFetch("/api/collections/transport-key", {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Could not fetch server transport encryption key.");
  }
  const data = (await res.json()) as TransportKeyPayload;
  if (!data?.keyId || !data?.publicKeySpkiB64) {
    throw new Error("Invalid transport encryption key response.");
  }
  cachedTransportKey = data;
  return data;
}

export function clearCachedTransportKey(): void {
  cachedTransportKey = null;
}

export function isBrowserEncryptedTransportReady(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.crypto?.subtle) &&
    Boolean(window.crypto?.getRandomValues)
  );
}

/**
 * Encrypts FB / IG / YT credentials in browser memory via WebCrypto (RSA-OAEP-256 + AES-256-GCM)
 * so zero plaintext tokens or client secrets ever cross the network wire.
 */
export async function encryptCredentialsForTransport(
  bundle: CredentialTransportBundle,
  forceRefreshKey = false
): Promise<EncryptedCredentialsEnvelope> {
  if (!isBrowserEncryptedTransportReady()) {
    throw new Error(
      "Encrypted credential transmission requires a Secure Context (HTTPS or localhost)."
    );
  }

  const keyInfo = await fetchTransportPublicKey(forceRefreshKey);
  const spkiBytes = base64ToUint8Array(keyInfo.publicKeySpkiB64);

  const rsaPublicKey = await window.crypto.subtle.importKey(
    "spki",
    spkiBytes.buffer as ArrayBuffer,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"]
  );

  const aesKey = await window.crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt"]
  );

  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode("postlok-creds-v1");
  const plaintext = new TextEncoder().encode(JSON.stringify(bundle));

  const cipherBuffer = await window.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv.buffer as ArrayBuffer,
      additionalData: aad.buffer as ArrayBuffer,
      tagLength: 128,
    },
    aesKey,
    plaintext
  );

  const rawAesKey = await window.crypto.subtle.exportKey("raw", aesKey);
  const wrappedKeyBuffer = await window.crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    rsaPublicKey,
    rawAesKey
  );

  return {
    v: 1,
    keyId: keyInfo.keyId,
    wrappedKey: arrayBufferToBase64(wrappedKeyBuffer),
    iv: arrayBufferToBase64(iv),
    ciphertext: arrayBufferToBase64(cipherBuffer),
  };
}
