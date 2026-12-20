import crypto from "node:crypto";
import type { Request, Response } from "express";
import type { AuthUserDTO } from "../shared/types";

export const AUTH_COOKIE_NAME = "postlok_session";
const LEGACY_AUTH_COOKIE_NAME = "pulsecraft_session";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: "admin" | "creator";
  iat: number;
  exp: number;
}

let cachedFallbackSecret: string | null = null;

function getAuthSecret(): string {
  const explicit =
    process.env.AUTH_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (explicit && explicit.length >= 16) {
    return explicit;
  }

  const fallbackSeed =
    process.env.CRON_SECRET?.trim() || process.env.MONGODB_URI?.trim();
  if (fallbackSeed) {
    return crypto
      .createHash("sha256")
      .update(`postlok-auth-key:${fallbackSeed}`)
      .digest("hex");
  }

  if (!cachedFallbackSecret) {
    cachedFallbackSecret = crypto.randomBytes(32).toString("hex");
    console.warn(
      "[PostLok Auth] AUTH_SECRET is not set; using ephemeral in-memory signing secret."
    );
  }
  return cachedFallbackSecret;
}

export function computeAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hexKey] = storedHash.split(":");
  if (!salt || !hexKey) return false;
  try {
    const expected = Buffer.from(hexKey, "hex");
    const derived = crypto.scryptSync(password, salt, 64);
    if (expected.length !== derived.length) return false;
    return crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function fromBase64Url(str: string): string {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(b64, "base64").toString("utf8");
}

export function signAuthToken(user: {
  id: string;
  email: string;
  name: string;
  role: "admin" | "creator";
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = toBase64Url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    } satisfies AuthTokenPayload)
  );
  const signingInput = `${header}.${payload}`;
  const sig = toBase64Url(
    crypto.createHmac("sha256", getAuthSecret()).update(signingInput).digest()
  );
  return `${signingInput}.${sig}`;
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;

  try {
    const signingInput = `${header}.${payload}`;
    const expectedSig = toBase64Url(
      crypto.createHmac("sha256", getAuthSecret()).update(signingInput).digest()
    );
    const actualBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return null;
    }

    const decoded = JSON.parse(fromBase64Url(payload)) as AuthTokenPayload;
    if (!decoded.sub || !decoded.email || !decoded.exp) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  const map: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

export function extractAuthTokenFromRequest(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[AUTH_COOKIE_NAME] || cookies[LEGACY_AUTH_COOKIE_NAME] || null;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return req.secure || forwardedProto === "https";
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = isHttpsRequest(req);

  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
    path: "/",
    maxAge: TOKEN_TTL_SECONDS * 1000,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);

  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
    path: "/",
  });
  res.clearCookie(LEGACY_AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
    path: "/",
  });
}

export function toAuthUserDto(doc: {
  _id: unknown;
  name: string;
  email: string;
  role: "admin" | "creator";
  lastLoginAt?: Date;
}): AuthUserDTO {
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    avatarInitials: computeAvatarInitials(doc.name),
    lastLoginAt: doc.lastLoginAt ? doc.lastLoginAt.toISOString() : undefined,
  };
}
