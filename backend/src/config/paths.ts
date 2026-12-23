import fsSync from "node:fs";
import path from "node:path";

/**
 * Resolves the backend package root reliably whether launched inside `backend/`
 * (`npm start` / Docker `/app`) or from the monorepo root (`node backend/dist/server.js`).
 */
export function resolveBackendRoot(): string {
  const cwd = process.cwd();
  if (fsSync.existsSync(path.join(cwd, "backend", "package.json"))) {
    return path.resolve(cwd, "backend");
  }
  if (fsSync.existsSync(path.join(cwd, "package.json"))) {
    return cwd;
  }
  return path.resolve(__dirname, "..", "..");
}

export function getBackendPublicDir(): string {
  return path.join(resolveBackendRoot(), "public");
}

export function getBackendAssetsDir(): string {
  return path.join(resolveBackendRoot(), "assets");
}

export function getGeneratedDir(): string {
  return path.join(getBackendPublicDir(), "generated");
}

/**
 * Resolves a relative `/generated/...` URL path safely inside `backend/public`.
 */
export function resolvePublicFilePath(relativeUrlPath: string): string {
  const cleanRel = relativeUrlPath.replace(/^\/+/, "");
  const publicDir = getBackendPublicDir();
  const resolved = path.resolve(publicDir, cleanRel);
  if (resolved !== publicDir && !resolved.startsWith(`${publicDir}${path.sep}`)) {
    throw new Error("Invalid public asset path.");
  }
  return resolved;
}
