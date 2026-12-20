const RAW_BASE = (process.env.NEXT_PUBLIC_API_URL || "")
  .trim()
  .replace(/\/+$/, "");

const TOKEN_STORAGE_KEY = "postlok_auth_token";
const LEGACY_TOKEN_STORAGE_KEY = "pulsecraft_auth_token";
const unauthorizedListeners = new Set<() => void>();

export function getApiBaseUrl(): string {
  return RAW_BASE;
}

export function getAuthToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return (
      window.localStorage.getItem(TOKEN_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_TOKEN_STORAGE_KEY) ||
      ""
    );
  } catch {
    return "";
  }
}

export function setAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      window.localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function subscribeUnauthorized(cb: () => void): () => void {
  unauthorizedListeners.add(cb);
  return () => {
    unauthorizedListeners.delete(cb);
  };
}

/**
 * Resolves a backend API endpoint or static media asset path (`/api/...` or `/generated/...`)
 * against NEXT_PUBLIC_API_URL when deployed separately from the backend server.
 */
export function apiUrl(path: string): string {
  if (!path) return "";
  if (
    /^https?:\/\//i.test(path) ||
    path.startsWith("data:") ||
    path.startsWith("blob:")
  ) {
    return path;
  }
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return RAW_BASE ? `${RAW_BASE}${normalized}` : normalized;
}

/**
 * Resolves image/video URLs returned by the backend (`/generated/...` or cloud CDN URL).
 */
export function mediaUrl(url?: string | null): string {
  if (!url) return "";
  return apiUrl(url);
}

/**
 * Authenticated fetch wrapper that routes relative `/api/...` calls to the separate
 * backend origin with Bearer token + credentials, and broadcasts 401 expiry cleanly.
 */
export async function apiFetch(
  input: string,
  init?: RequestInit
): Promise<Response> {
  const headers = new Headers(init?.headers || {});
  const token = getAuthToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(apiUrl(input), {
    ...init,
    headers,
    credentials: init?.credentials ?? "include",
  });

  const isAuthEndpoint =
    input.startsWith("/api/auth/login") ||
    input.startsWith("/api/auth/register") ||
    input.startsWith("/api/auth/session") ||
    input.startsWith("/api/auth/status");

  if (res.status === 401 && !isAuthEndpoint) {
    setAuthToken(null);
    unauthorizedListeners.forEach((cb) => cb());
  }

  return res;
}
