import fs from "node:fs/promises";
import path from "node:path";
import { resolvePublicFilePath } from "../config/paths";
import type { IGeneratedPost } from "../models/GeneratedPost";
import type { PublishTargetPlatform } from "../shared/constants";
import {
  buildFacebookFormat,
  buildInstagramFormat,
  buildYouTubeFormat,
} from "../shared/platformFormatter";
import type {
  PlatformPublishEntry,
  PlatformPublishOutcome,
} from "../shared/types";
import { resolveCollectionCredentials } from "./collectionService";
import {
  isFacebookConfigured,
  publishToFacebookPage,
  publishVideoToFacebookPage,
} from "./facebookPublisher";
import {
  isInstagramConfigured,
  publishPhotoToInstagram,
  publishReelToInstagram,
} from "./instagramPublisher";
import {
  isYouTubeConfigured,
  publishShortToYouTube,
} from "./youtubePublisher";

export async function loadVideoBufferFromUrl(videoUrl: string): Promise<{
  buffer: Buffer;
  filename: string;
  mimeType: string;
}> {
  if (videoUrl.startsWith("/")) {
    const absPath = resolvePublicFilePath(videoUrl);
    const buffer = await fs.readFile(absPath);
    return {
      buffer,
      filename: path.basename(absPath) || "postlok-reel.mp4",
      mimeType: absPath.endsWith(".webm") ? "video/webm" : "video/mp4",
    };
  }

  const res = await fetch(videoUrl, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) {
    throw new Error(`Could not fetch rendered video (${res.status}).`);
  }
  const arr = await res.arrayBuffer();
  const mime = res.headers.get("content-type") || "video/mp4";
  return {
    buffer: Buffer.from(arr),
    filename: mime.includes("webm") ? "postlok-reel.webm" : "postlok-reel.mp4",
    mimeType: mime,
  };
}

export function normalizePublishPlatforms(
  input?: unknown,
  fallback: PublishTargetPlatform[] = ["facebook"]
): PublishTargetPlatform[] {
  if (!Array.isArray(input) || input.length === 0) {
    return fallback;
  }
  const valid = input.filter(
    (p): p is PublishTargetPlatform =>
      p === "facebook" || p === "instagram" || p === "youtube"
  );
  return valid.length > 0 ? Array.from(new Set(valid)) : fallback;
}

export async function publishPostToPlatforms(params: {
  post: IGeneratedPost;
  platforms: PublishTargetPlatform[];
  scheduledFor?: Date | null;
  videoUrlOverride?: string;
  uploadedVideo?: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
  };
}): Promise<{
  outcomes: PlatformPublishOutcome[];
  publishResults: Partial<Record<PublishTargetPlatform, PlatformPublishEntry>>;
  anySucceeded: boolean;
}> {
  const { post, scheduledFor } = params;
  const platforms = normalizePublishPlatforms(params.platforms, ["facebook"]);
  const targetVideoUrl = params.videoUrlOverride?.trim() || post.videoUrl?.trim() || "";
  const resolvedCreds = await resolveCollectionCredentials(
    post.collectionId ? String(post.collectionId) : undefined
  );

  let cachedVideo:
    | { buffer: Buffer; filename: string; mimeType: string }
    | null = params.uploadedVideo || null;

  async function ensureVideoBuffer() {
    if (cachedVideo) return cachedVideo;
    if (!targetVideoUrl) return null;
    cachedVideo = await loadVideoBufferFromUrl(targetVideoUrl);
    return cachedVideo;
  }

  const nextResults: Partial<Record<PublishTargetPlatform, PlatformPublishEntry>> = {
    ...(post.publishResults || {}),
  };
  const outcomes: PlatformPublishOutcome[] = [];

  for (const platform of platforms) {
    try {
      if (platform === "facebook") {
        const fbCfg = isFacebookConfigured(resolvedCreds.facebook);
        if (!fbCfg.configured) {
          throw new Error(
            `Facebook Page credentials not configured for "${resolvedCreds.collectionName}". Open Accounts -> Edit to connect Facebook.`
          );
        }
        const fbFormatted = buildFacebookFormat(post);

        let res;
        if (targetVideoUrl && !scheduledFor) {
          const vid = await ensureVideoBuffer();
          if (vid) {
            res = await publishVideoToFacebookPage({
              videoBuffer: vid.buffer,
              filename: vid.filename,
              mimeType: vid.mimeType,
              description: fbFormatted.text,
              title: post.hookLine,
              credentials: resolvedCreds.facebook,
            });
          } else {
            res = await publishToFacebookPage({
              message: fbFormatted.text,
              imageUrl: post.imageUrl || undefined,
              scheduledFor,
              credentials: resolvedCreds.facebook,
            });
          }
        } else {
          res = await publishToFacebookPage({
            message: fbFormatted.text,
            imageUrl: post.imageUrl || undefined,
            scheduledFor,
            credentials: resolvedCreds.facebook,
          });
        }

        const postUrl = `https://www.facebook.com/${res.platformPostId}`;
        nextResults.facebook = {
          status: res.status,
          platformPostId: res.platformPostId,
          postUrl,
          publishedAt: new Date().toISOString(),
        };
        outcomes.push({
          platform: "facebook",
          ok: true,
          status: res.status,
          platformPostId: res.platformPostId,
          postUrl,
        });
      } else if (platform === "instagram") {
        const igCfg = isInstagramConfigured(resolvedCreds.instagram);
        if (!igCfg.configured) {
          throw new Error(
            `Instagram is not configured for "${resolvedCreds.collectionName}". Link an IG Professional account to this collection's Facebook Page or set Instagram Account ID.`
          );
        }
        const igFormatted = buildInstagramFormat(post);
        let res;
        if (targetVideoUrl) {
          res = await publishReelToInstagram({
            videoUrl: targetVideoUrl,
            caption: igFormatted.fullCaption,
            credentials: resolvedCreds.instagram,
          });
        } else if (post.imageUrl) {
          res = await publishPhotoToInstagram({
            imageUrl: post.imageUrl,
            caption: igFormatted.fullCaption,
            credentials: resolvedCreds.instagram,
          });
        } else {
          throw new Error(
            "Instagram requires an image or 9:16 MP4 Reel video (text-only posts are not supported by Instagram API)."
          );
        }

        nextResults.instagram = {
          status: res.status,
          platformPostId: res.platformPostId,
          postUrl: res.postUrl,
          publishedAt: new Date().toISOString(),
        };
        outcomes.push({
          platform: "instagram",
          ok: true,
          status: res.status,
          platformPostId: res.platformPostId,
          postUrl: res.postUrl,
        });
      } else if (platform === "youtube") {
        const ytCfg = isYouTubeConfigured(resolvedCreds.youtube);
        if (!ytCfg.configured) {
          throw new Error(
            `YouTube Data API v3 is not configured for "${resolvedCreds.collectionName}". Open Accounts -> Edit to connect YouTube Shorts.`
          );
        }
        const vid = await ensureVideoBuffer();
        if (!vid) {
          throw new Error(
            "YouTube Shorts requires a rendered 9:16 MP4 Reel video. Render the Video Reel first."
          );
        }
        const ytFormatted = buildYouTubeFormat(post);
        const res = await publishShortToYouTube({
          videoBuffer: vid.buffer,
          mimeType: vid.mimeType,
          title: ytFormatted.title,
          description: ytFormatted.description,
          tags: ytFormatted.tags,
          credentials: resolvedCreds.youtube,
        });

        nextResults.youtube = {
          status: res.status,
          platformPostId: res.platformPostId,
          postUrl: res.postUrl,
          publishedAt: new Date().toISOString(),
        };
        outcomes.push({
          platform: "youtube",
          ok: true,
          status: res.status,
          platformPostId: res.platformPostId,
          postUrl: res.postUrl,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Publish failed";
      nextResults[platform] = {
        status: "failed",
        error: msg,
      };
      outcomes.push({
        platform,
        ok: false,
        error: msg,
      });
    }
  }

  const anySucceeded = outcomes.some((o) => o.ok);
  const firstOk = outcomes.find((o) => o.ok);

  post.publishResults = nextResults;
  post.markModified("publishResults");
  if (anySucceeded) {
    post.status = scheduledFor && firstOk?.status === "scheduled" ? "scheduled" : "posted";
    if (!post.publishedPlatformPostId && firstOk?.platformPostId) {
      post.publishedPlatformPostId = firstOk.platformPostId;
    }
    if (scheduledFor && post.status === "scheduled") {
      post.scheduledFor = scheduledFor;
    }
  }
  await post.save();

  return {
    outcomes,
    publishResults: nextResults,
    anySucceeded,
  };
}
