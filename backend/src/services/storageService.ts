import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getGeneratedDir } from "../config/paths";

export interface StoredImageResult {
  url: string;
  provider: "local" | "cloudinary" | "s3";
}

function getExtensionFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("jpeg") || lower.includes("jpg")) return "jpg";
  if (lower.includes("webp")) return "webp";
  return "png";
}

/**
 * Pluggable image storage adapter.
 * Defaults to local `public/generated/` storage; set IMAGE_STORAGE_PROVIDER=cloudinary
 * (or s3) to switch to cloud object storage via environment variables.
 */
export async function saveGeneratedImage(params: {
  base64Data: string;
  mimeType: string;
  prefix?: string;
}): Promise<StoredImageResult> {
  const provider = (process.env.IMAGE_STORAGE_PROVIDER || "local").toLowerCase();
  const ext = getExtensionFromMime(params.mimeType);
  const safePrefix = (params.prefix || "pulsecraft").replace(/[^a-z0-9-_]/gi, "");
  const fileName = `${safePrefix}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.${ext}`;

  if (provider === "cloudinary") {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET?.trim();
    if (cloudName && uploadPreset) {
      const formData = new FormData();
      formData.append(
        "file",
        `data:${params.mimeType || "image/png"};base64,${params.base64Data}`
      );
      formData.append("upload_preset", uploadPreset);
      formData.append("public_id", fileName.replace(/\.[^.]+$/, ""));

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Cloudinary upload failed (${res.status}): ${text}`);
      }

      const data = (await res.json()) as { secure_url?: string };
      if (!data.secure_url) {
        throw new Error("Cloudinary upload succeeded but returned no secure_url.");
      }

      return { url: data.secure_url, provider: "cloudinary" };
    }
  }

  if (provider === "s3") {
    const s3Base = process.env.S3_PUBLIC_BASE_URL?.trim();
    const s3Bucket = process.env.S3_BUCKET?.trim();
    if (s3Base && s3Bucket) {
      const buffer = Buffer.from(params.base64Data, "base64");
      const targetUrl = `${s3Base.replace(/\/$/, "")}/${fileName}`;
      const res = await fetch(targetUrl, {
        method: "PUT",
        headers: {
          "Content-Type": params.mimeType || "image/png",
        },
        body: buffer,
      });

      if (res.ok) {
        return { url: targetUrl, provider: "s3" };
      }
    }
  }

  // Default: Local disk persistence in backend/public/generated/
  const outputDir = getGeneratedDir();
  await fs.mkdir(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, fileName);
  const buffer = Buffer.from(params.base64Data, "base64");
  await fs.writeFile(outputPath, buffer);

  return {
    url: `/generated/${fileName}`,
    provider: "local",
  };
}

export interface StoredVideoResult {
  url: string;
  localPath: string;
  provider: "local" | "cloudinary" | "s3";
}

/**
 * Persists a server-rendered MP4 video into `public/generated/` (plus optional
 * Cloudinary/S3 cloud mirror) so both browser preview and Facebook Graph upload
 * can stream it cleanly.
 */
export async function saveGeneratedVideo(params: {
  buffer: Buffer;
  prefix?: string;
}): Promise<StoredVideoResult> {
  const safePrefix = (params.prefix || "pulsecraft-reel").replace(
    /[^a-z0-9-_]/gi,
    ""
  );
  const fileName = `${safePrefix}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.mp4`;

  const outputDir = getGeneratedDir();
  await fs.mkdir(outputDir, { recursive: true });
  const localPath = path.join(outputDir, fileName);
  await fs.writeFile(localPath, params.buffer);

  const provider = (process.env.IMAGE_STORAGE_PROVIDER || "local").toLowerCase();

  if (provider === "cloudinary") {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET?.trim();
    if (cloudName && uploadPreset) {
      const formData = new FormData();
      formData.append(
        "file",
        new Blob([new Uint8Array(params.buffer)], { type: "video/mp4" }),
        fileName
      );
      formData.append("upload_preset", uploadPreset);
      formData.append("public_id", fileName.replace(/\.[^.]+$/, ""));

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/video/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      if (res.ok) {
        const data = (await res.json()) as { secure_url?: string };
        if (data.secure_url) {
          return {
            url: data.secure_url,
            localPath,
            provider: "cloudinary",
          };
        }
      }
    }
  }

  return {
    url: `/generated/${fileName}`,
    localPath,
    provider: "local",
  };
}
