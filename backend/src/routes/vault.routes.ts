import { Router } from "express";
import multer from "multer";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import { GeneratedPost } from "../models/GeneratedPost";
import { deleteGeneratedPostsAndRelations } from "../services/cleanupService";
import { FacebookPublishError } from "../services/facebookPublisher";
import {
  normalizePublishPlatforms,
  publishPostToPlatforms,
} from "../services/multiPlatformPublisher";
import { asyncHandler, sendApiError } from "../utils/apiHelpers";
import { computePostMetrics } from "../utils/readability";

export const vaultRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

vaultRouter.get(
  "/",
  asyncHandler(async (req: ScopedRequest, res) => {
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
    if (req.collectionId) query.collectionId = req.collectionId;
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
  asyncHandler(async (req: ScopedRequest, res) => {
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
      ...(req.collectionId ? { collectionId: req.collectionId } : {}),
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
      youtubeTitle: String(body.youtubeTitle || ""),
      youtubeDescription: String(body.youtubeDescription || ""),
      youtubeTags: Array.isArray(body.youtubeTags) ? body.youtubeTags : [],
      instagramHashtags: Array.isArray(body.instagramHashtags)
        ? body.instagramHashtags
        : [],
      analytics,
      status: body.status || "ready",
      isFavorite: Boolean(body.isFavorite),
    });

    return res.status(201).json({ post: created.toObject() });
  })
);

vaultRouter.get(
  "/:id",
  asyncHandler(async (req: ScopedRequest, res) => {
    const { id } = req.params;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const post = await GeneratedPost.findOne({ _id: id, ...scope })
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
  asyncHandler(async (req: ScopedRequest, res) => {
    const { id } = req.params;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const existing = await GeneratedPost.findOne({ _id: id, ...scope });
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
      "youtubeTitle",
      "youtubeDescription",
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
      "youtubeTags",
      "instagramHashtags",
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
  asyncHandler(async (req: ScopedRequest, res) => {
    const id = String(req.params.id || "");
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const result = await deleteGeneratedPostsAndRelations({ _id: id }, scope);
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: "Post not found." });
    }

    return res.json({
      deleted: true,
      id,
      removedFilesCount: result.removedFilesCount,
    });
  })
);

vaultRouter.post("/:id/publish", async (req: ScopedRequest, res) => {
  try {
    const { id } = req.params;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const post = await GeneratedPost.findOne({ _id: id, ...scope });
    if (!post) {
      return res.status(404).json({ error: "Post not found." });
    }

    const body = (req.body || {}) as {
      scheduledFor?: string;
      platforms?: string[];
      videoUrl?: string;
    };

    const scheduledDate = body.scheduledFor
      ? new Date(body.scheduledFor)
      : null;
    const platforms = normalizePublishPlatforms(body.platforms, ["facebook"]);

    const { outcomes, anySucceeded } = await publishPostToPlatforms({
      post,
      platforms,
      scheduledFor: scheduledDate,
      videoUrlOverride: body.videoUrl,
    });

    if (!anySucceeded) {
      const firstErr = outcomes.find((o) => !o.ok)?.error || "Publish failed";
      return res.status(400).json({
        error:
          outcomes.length > 1
            ? outcomes.map((o) => `${o.platform}: ${o.error}`).join(" | ")
            : firstErr,
        outcomes,
        post: post.toObject(),
      });
    }

    const primaryOk = outcomes.find((o) => o.ok);
    return res.json({
      post: post.toObject(),
      outcomes,
      publishResult: {
        platformPostId: primaryOk?.platformPostId || "",
        status: primaryOk?.status || "posted",
        scheduledFor: scheduledDate,
      },
    });
  } catch (err) {
    if (err instanceof FacebookPublishError) {
      return res.status(err.statusCode).json({
        error: err.message,
        code: "META_GRAPH_ERROR",
        metaCode: err.metaCode,
      });
    }
    return sendApiError(res, err, "Failed to publish post");
  }
});

vaultRouter.post("/:id/publish-video", upload.single("video"), async (req: ScopedRequest, res) => {
  try {
    const { id } = req.params;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const post = await GeneratedPost.findOne({ _id: id, ...scope });
    if (!post) {
      return res.status(404).json({ error: "Post not found." });
    }

    const body = (req.body || {}) as {
      videoUrl?: string;
      platforms?: string[] | string;
    };

    let rawPlatforms: unknown = body.platforms;
    if (typeof body.platforms === "string") {
      try {
        rawPlatforms = JSON.parse(body.platforms);
      } catch {
        rawPlatforms = body.platforms.split(",").map((s) => s.trim());
      }
    }
    const platforms = normalizePublishPlatforms(rawPlatforms, ["facebook"]);

    let uploadedVideo:
      | { buffer: Buffer; filename: string; mimeType: string }
      | undefined;

    const targetUrl = body.videoUrl?.trim() || post.videoUrl?.trim() || "";
    if (req.file) {
      uploadedVideo = {
        buffer: req.file.buffer,
        filename: req.file.originalname || "postlok-reel.mp4",
        mimeType: req.file.mimetype || "video/mp4",
      };
    } else if (!targetUrl) {
      return res.status(400).json({
        error:
          "No rendered FFmpeg MP4 video found on this post yet. Render the 9:16 Reel first.",
      });
    }

    const { outcomes, anySucceeded } = await publishPostToPlatforms({
      post,
      platforms,
      videoUrlOverride: targetUrl || undefined,
      uploadedVideo,
    });

    if (!anySucceeded) {
      const firstErr = outcomes.find((o) => !o.ok)?.error || "Video publish failed";
      return res.status(400).json({
        error:
          outcomes.length > 1
            ? outcomes.map((o) => `${o.platform}: ${o.error}`).join(" | ")
            : firstErr,
        outcomes,
        post: post.toObject(),
      });
    }

    const primaryOk = outcomes.find((o) => o.ok);
    return res.json({
      post: post.toObject(),
      outcomes,
      publishResult: {
        platformPostId: primaryOk?.platformPostId || "",
        status: "posted",
        scheduledFor: null,
      },
    });
  } catch (err) {
    if (err instanceof FacebookPublishError) {
      return res.status(err.statusCode).json({
        error: err.message,
        code: "META_GRAPH_ERROR",
        metaCode: err.metaCode,
      });
    }
    return sendApiError(res, err, "Failed to publish video");
  }
});
