import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { resolvePublicFilePath } from "../config/paths";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { GeneratedPost } from "../models/GeneratedPost";
import {
  FacebookPublishError,
  publishToFacebookPage,
  publishVideoToFacebookPage,
} from "../services/facebookPublisher";
import { asyncHandler, sendApiError } from "../utils/apiHelpers";
import { computePostMetrics } from "../utils/readability";

export const vaultRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

async function readVideoBufferFromUrl(videoUrl: string): Promise<{
  buffer: Buffer;
  filename: string;
  mimeType: string;
}> {
  if (videoUrl.startsWith("/")) {
    const absPath = resolvePublicFilePath(videoUrl);
    const buffer = await fs.readFile(absPath);
    return {
      buffer,
      filename: path.basename(absPath) || "pulsecraft-reel.mp4",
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
    filename: mime.includes("webm") ? "pulsecraft-reel.webm" : "pulsecraft-reel.mp4",
    mimeType: mime,
  };
}

vaultRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    if (!isMongoConfigured()) {
      return res.json({ posts: [], dbConfigured: false });
    }

    await connectToDatabase();
    const origin = typeof req.query.origin === "string" ? req.query.origin : "";
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const platform =
      typeof req.query.platform === "string" ? req.query.platform : "";
    const favorite = req.query.favorite === "true";
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const limitParam =
      typeof req.query.limit === "string" ? Number(req.query.limit) : 100;
    const limit =
      Number.isFinite(limitParam) && limitParam > 0
        ? Math.min(100, limitParam)
        : 100;

    const query: Record<string, unknown> = {};
    if (origin && origin !== "all") query.origin = origin;
    if (status && status !== "all") query.status = status;
    if (platform && platform !== "all") query.platform = platform;
    if (favorite) query.isFavorite = true;
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [
        { hookLine: regex },
        { postBody: regex },
        { engagementCta: regex },
        { keywordsUsed: regex },
        { hashtags: regex },
      ];
    }

    const posts = await GeneratedPost.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate("sourcePostId")
      .lean();

    return res.json({ posts, dbConfigured: true });
  })
);

vaultRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    await connectToDatabase();
    const body = (req.body || {}) as Record<string, unknown>;
    const hookLine = String(body.hookLine || "").trim();
    const postBody = String(body.postBody || "").trim();
    const engagementCta = String(body.engagementCta || "").trim();

    if (!hookLine || !postBody) {
      return res
        .status(400)
        .json({ error: "hookLine and postBody are required." });
    }

    const analytics = computePostMetrics({
      hookLine,
      postBody,
      engagementCta,
      modelWhyItWorks: String(
        (body.analytics as { whyItWorks?: string } | undefined)?.whyItWorks || ""
      ),
    });

    const created = await GeneratedPost.create({
      origin: body.origin === "agent" ? "agent" : "manual",
      inputRaw: String(body.inputRaw || hookLine),
      platform: body.platform || "facebook",
      language: body.language || "English",
      tone: body.tone || "Sharp & Conversational",
      frameworkUsed: body.frameworkUsed || "Custom Edit",
      openingPattern: body.openingPattern || "Direct Hook",
      hookLine,
      postBody,
      engagementCta: engagementCta || "What is your take?",
      hashtags: Array.isArray(body.hashtags) ? body.hashtags : [],
      keywordsUsed: Array.isArray(body.keywordsUsed) ? body.keywordsUsed : [],
      alternateHooks: Array.isArray(body.alternateHooks) ? body.alternateHooks : [],
      imagePrompt: String(body.imagePrompt || ""),
      imageUrl: String(body.imageUrl || ""),
      imageStyle: body.imageStyle || "Editorial Photography",
      aspectRatio: body.aspectRatio || "9:16",
      imageModelUsed: String(body.imageModelUsed || "cloudflare-flux-schnell"),
      videoPrompt: String(body.videoPrompt || ""),
      videoMotionStyle: body.videoMotionStyle || "Ken Burns Cinematic Zoom",
      videoHookOverlay: String(body.videoHookOverlay || ""),
      videoCaptions: Array.isArray(body.videoCaptions) ? body.videoCaptions : [],
      videoAccentColor: String(body.videoAccentColor || "#6366f1"),
      videoDurationSec: Number(body.videoDurationSec || 15),
      videoUrl: String(body.videoUrl || ""),
      narrationScript: String(body.narrationScript || ""),
      audioMood: String(body.audioMood || "Warm Storytelling"),
      videoScenes: Array.isArray(body.videoScenes) ? body.videoScenes : [],
      analytics,
      status: body.status || "ready",
      isFavorite: Boolean(body.isFavorite),
    });

    return res.status(201).json({ post: created.toObject() });
  })
);

vaultRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await connectToDatabase();

    const post = await GeneratedPost.findById(id)
      .populate("sourcePostId")
      .lean();

    if (!post) {
      return res.status(404).json({ error: "Post not found." });
    }

    return res.json({ post });
  })
);

vaultRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await connectToDatabase();

    const existing = await GeneratedPost.findById(id);
    if (!existing) {
      return res.status(404).json({ error: "Post not found." });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const scalarFields = [
      "hookLine",
      "postBody",
      "engagementCta",
      "imagePrompt",
      "imageUrl",
      "imageStyle",
      "aspectRatio",
      "status",
      "videoPrompt",
      "videoMotionStyle",
      "videoHookOverlay",
      "videoAccentColor",
      "videoDurationSec",
      "videoUrl",
      "narrationScript",
      "audioMood",
    ] as const;

    for (const key of scalarFields) {
      if (body[key] !== undefined) {
        existing.set(key, body[key]);
      }
    }

    const arrayFields = [
      "hashtags",
      "keywordsUsed",
      "alternateHooks",
      "videoCaptions",
      "videoScenes",
    ] as const;
    for (const key of arrayFields) {
      if (Array.isArray(body[key])) {
        existing.set(key, body[key]);
      }
    }

    if (typeof body.isFavorite === "boolean") {
      existing.isFavorite = body.isFavorite;
    }

    if (
      body.hookLine !== undefined ||
      body.postBody !== undefined ||
      body.engagementCta !== undefined
    ) {
      existing.analytics = computePostMetrics({
        hookLine: existing.hookLine,
        postBody: existing.postBody,
        engagementCta: existing.engagementCta,
        modelWhyItWorks: existing.analytics?.whyItWorks,
      });
    }

    await existing.save();
    return res.json({ post: existing.toObject() });
  })
);

vaultRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await connectToDatabase();

    const deleted = await GeneratedPost.findByIdAndDelete(id).lean();
    if (!deleted) {
      return res.status(404).json({ error: "Post not found." });
    }

    return res.json({ deleted: true, id });
  })
);

vaultRouter.post("/:id/publish", async (req, res) => {
  try {
    const { id } = req.params;
    await connectToDatabase();

    const post = await GeneratedPost.findById(id);
    if (!post) {
      return res.status(404).json({ error: "Post not found." });
    }

    const body = (req.body || {}) as { scheduledFor?: string };

    const message = [
      post.hookLine,
      post.postBody,
      post.engagementCta,
      (post.hashtags || []).join(" "),
    ]
      .filter(Boolean)
      .join("\n\n");

    const scheduledDate = body.scheduledFor
      ? new Date(body.scheduledFor)
      : null;

    const result = await publishToFacebookPage({
      message,
      imageUrl: post.imageUrl || undefined,
      scheduledFor: scheduledDate,
    });

    post.status = result.status;
    post.publishedPlatformPostId = result.platformPostId;
    if (scheduledDate) {
      post.scheduledFor = scheduledDate;
    }
    await post.save();

    return res.json({
      post: post.toObject(),
      publishResult: result,
    });
  } catch (err) {
    if (err instanceof FacebookPublishError) {
      return res.status(err.statusCode).json({
        error: err.message,
        code: "META_GRAPH_ERROR",
        metaCode: err.metaCode,
      });
    }
    return sendApiError(res, err, "Failed to publish post to Facebook Page");
  }
});

vaultRouter.post("/:id/publish-video", upload.single("video"), async (req, res) => {
  try {
    const { id } = req.params;
    await connectToDatabase();

    const post = await GeneratedPost.findById(id);
    if (!post) {
      return res.status(404).json({ error: "Post not found." });
    }

    let videoBuffer: Buffer;
    let filename = `pulsecraft-reel-${id}.mp4`;
    let mimeType = "video/mp4";

    if (req.file) {
      videoBuffer = req.file.buffer;
      filename = req.file.originalname || "pulsecraft-reel.mp4";
      mimeType = req.file.mimetype || "video/mp4";
    } else {
      const body = (req.body || {}) as { videoUrl?: string };
      const targetUrl = body.videoUrl?.trim() || post.videoUrl?.trim();
      if (!targetUrl) {
        return res.status(400).json({
          error:
            "No rendered FFmpeg MP4 video found on this post yet. Render the 9:16 Reel first.",
        });
      }
      const loaded = await readVideoBufferFromUrl(targetUrl);
      videoBuffer = loaded.buffer;
      filename = loaded.filename;
      mimeType = loaded.mimeType;
    }

    const description = [
      post.hookLine,
      post.postBody,
      post.engagementCta,
      post.hashtags?.join(" "),
    ]
      .filter(Boolean)
      .join("\n\n");

    const result = await publishVideoToFacebookPage({
      videoBuffer,
      filename,
      mimeType,
      description,
      title: post.hookLine,
    });

    post.status = "posted";
    post.publishedPlatformPostId = result.platformPostId;
    await post.save();

    return res.json({
      post: post.toObject(),
      publishResult: result,
    });
  } catch (err) {
    if (err instanceof FacebookPublishError) {
      return res.status(err.statusCode).json({
        error: err.message,
        code: "META_GRAPH_ERROR",
        metaCode: err.metaCode,
      });
    }
    return sendApiError(res, err, "Failed to publish video to Facebook Page");
  }
});
