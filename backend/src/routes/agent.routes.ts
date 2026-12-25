import { Router } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import { AgentRunLog } from "../models/AgentRunLog";
import { AnalyzedSourcePost } from "../models/AnalyzedSourcePost";
import { AutomationConfig } from "../models/AutomationConfig";
import { TrackedSource } from "../models/TrackedSource";
import {
  deleteAnalyzedPostsAndRelations,
  deleteTrackedSourceAndRelations,
} from "../services/cleanupService";
import {
  mapWatchlistToTargetPlatform,
  rewriteAndQueueAnalyzedPost,
  runAgentPipeline,
} from "../services/agentOrchestrator";
import {
  checkAndRunDueAutomation,
  ensureSchedulerRunning,
  getOrCreateAutomationConfig,
  recordManualRunTimestamp,
  updateAutomationConfig,
} from "../services/automationScheduler";
import { getAutomationConfigKey } from "../services/collectionService";
import type {
  ContentLanguage,
  PublishTargetPlatform,
  WatchlistPlatform,
} from "../shared/constants";
import { normalizePublishPlatforms } from "../services/multiPlatformPublisher";
import { asyncHandler, sendApiError } from "../utils/apiHelpers";

export const agentRouter = Router();

function extractHandle(profileUrl: string, fallbackName: string): string {
  try {
    const u = new URL(profileUrl);
    const segments = u.pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1];
    if (last) return last.replace(/^@/, "");
  } catch {
    // ignore parse error
  }
  return fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function detectPlatformFromUrl(url: string): WatchlistPlatform {
  const lower = url.toLowerCase();
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) return "youtube";
  if (lower.includes("bsky.app")) return "bluesky";
  if (lower.includes("reddit.com")) return "reddit";
  if (lower.includes("instagram.com")) return "instagram";
  if (lower.includes("twitter.com") || lower.includes("x.com")) return "x";
  if (lower.includes("linkedin.com")) return "linkedin";
  if (
    lower.includes("substack.com") ||
    lower.includes("/feed") ||
    lower.endsWith(".xml") ||
    lower.includes("rss")
  ) {
    return "rss";
  }
  return "facebook";
}

function deriveSourceName(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    const candidate =
      parts.find((p) => p.startsWith("@")) ||
      parts[parts.length - 1] ||
      u.hostname.replace(/^www\./, "");
    return candidate.replace(/^@/, "").replace(/[-_]/g, " ");
  } catch {
    return url.slice(0, 32);
  }
}

agentRouter.get(
  "/config",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured()) {
      return res.json({
        dbConfigured: false,
        config: {
          isEnabled: false,
          scheduleMode: "interval",
          contentSourceMode: "watchlist",
          trendArea: "India",
          trendLang: "hi",
          trendWindow: "1d",
          trendTopic: "",
          trendSubreddit: "",
          trendMinScore: 60,
          trendFallbackToWatchlist: true,
          intervalMinutes: 0,
          dailyTimes: [],
          timezone: "Asia/Kolkata",
          targetLanguage: "Hindi",
          targetTone: "Sharp & Conversational",
          highInteractionMode: true,
          forceAutoPublish: true,
          publishPlatforms: ["facebook"],
          autoGenerateReels: true,
          maxPostsPerRun: 2,
          isRunning: false,
          liveStage: "idle",
          liveProgress: 0,
          liveMessage: "",
          lastRunAt: null,
          nextRunAt: null,
          lastRunSummary: "",
        },
      });
    }

    ensureSchedulerRunning();
    const dueResult = await checkAndRunDueAutomation(req.collectionId).catch(() => ({
      ran: false,
    }));
    const config = await getOrCreateAutomationConfig(req.collectionId);

    return res.json({
      dbConfigured: true,
      config,
      triggeredDueRun: dueResult.ran,
    });
  })
);

agentRouter.patch(
  "/config",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      action?: "pause" | "resume" | "stop";
      isEnabled?: boolean;
      scheduleMode?: "interval" | "daily_times";
      contentSourceMode?: "watchlist" | "local_trends" | "hybrid";
      trendArea?: string;
      trendLang?: "en" | "hi";
      trendWindow?: "1h" | "1d" | "7d";
      trendTopic?: string;
      trendSubreddit?: string;
      trendMinScore?: number;
      trendFallbackToWatchlist?: boolean;
      intervalMinutes?: number;
      dailyTimes?: string[];
      timezone?: string;
      targetLanguage?: ContentLanguage;
      targetTone?: string;
      highInteractionMode?: boolean;
      forceAutoPublish?: boolean;
      publishPlatforms?: PublishTargetPlatform[];
      autoGenerateReels?: boolean;
      maxPostsPerRun?: number;
    };

    const config = await updateAutomationConfig(body, req.collectionId);
    return res.json({ config, saved: true });
  })
);

agentRouter.get(
  "/logs",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured()) {
      return res.json({ logs: [], dbConfigured: false });
    }
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};
    const logs = await AgentRunLog.find(scope)
      .sort({ startedAt: -1 })
      .limit(25)
      .lean();
    return res.json({ logs, dbConfigured: true });
  })
);

agentRouter.delete(
  "/logs",
  asyncHandler(async (req: ScopedRequest, res) => {
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";

    if (id) {
      const deleted = await AgentRunLog.findOneAndDelete({ _id: id, ...scope }).lean();
      if (!deleted) {
        return res.status(404).json({ error: "Run log not found." });
      }
      return res.json({ deleted: true, id });
    }

    const result = await AgentRunLog.deleteMany(scope);
    return res.json({ deletedCount: result.deletedCount ?? 0 });
  })
);

agentRouter.get(
  "/posts",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured()) {
      return res.json({ posts: [], dbConfigured: false });
    }

    await connectToDatabase();
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const sourceId =
      typeof req.query.sourceId === "string" ? req.query.sourceId : "";

    const query: Record<string, unknown> = {};
    if (req.collectionId) query.collectionId = req.collectionId;
    if (status && status !== "all") query.pipelineStatus = status;
    if (sourceId && sourceId !== "all") query.sourceId = sourceId;

    const posts = await AnalyzedSourcePost.find(query)
      .sort({ createdAt: -1 })
      .limit(80)
      .populate("sourceId", "name platform handle")
      .lean();

    return res.json({ posts, dbConfigured: true });
  })
);

agentRouter.delete(
  "/posts",
  asyncHandler(async (req: ScopedRequest, res) => {
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};
    const id = typeof req.query.id === "string" ? req.query.id : "";
    const demoOnly = req.query.demoOnly === "true";
    const all = req.query.all === "true";

    if (demoOnly) {
      const result = await deleteAnalyzedPostsAndRelations(
        { externalPostId: { $regex: /^demo-/ } },
        scope
      );
      return res.json({
        deletedCount: result.deletedAnalyzedCount,
        deletedGeneratedCount: result.deletedGeneratedCount,
        removedFilesCount: result.removedFilesCount,
      });
    }

    if (all) {
      const result = await deleteAnalyzedPostsAndRelations({}, scope);
      return res.json({
        deletedCount: result.deletedAnalyzedCount,
        deletedGeneratedCount: result.deletedGeneratedCount,
        removedFilesCount: result.removedFilesCount,
      });
    }

    if (id) {
      const result = await deleteAnalyzedPostsAndRelations({ _id: id }, scope);
      if (result.deletedAnalyzedCount === 0) {
        return res.status(404).json({ error: "Analyzed post not found." });
      }
      return res.json({
        deleted: true,
        id,
        deletedGeneratedCount: result.deletedGeneratedCount,
        removedFilesCount: result.removedFilesCount,
      });
    }

    return res.status(400).json({ error: "Specify id, demoOnly=true, or all=true" });
  })
);

agentRouter.post(
  "/posts/:id/rewrite",
  asyncHandler(async (req: ScopedRequest, res) => {
    const id = req.params.id;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const doc = await AnalyzedSourcePost.findOne({ _id: id, ...scope }).lean();
    if (!doc) {
      return res.status(404).json({ error: "Analyzed post not found." });
    }

    const config = await getOrCreateAutomationConfig(req.collectionId);
    const targetPlatform = mapWatchlistToTargetPlatform(doc.platform, true);

    const analysis = doc.agentAnalysis
      ? {
          isNoiseOrAd: Boolean(doc.agentAnalysis.isNoiseOrAd),
          worthinessScore: doc.agentAnalysis.worthinessScore ?? 75,
          coreTopic: doc.agentAnalysis.coreTopic || "Topic",
          hookPatternUsed: doc.agentAnalysis.hookPatternUsed || "Hook",
          emotionalTrigger: doc.agentAnalysis.emotionalTrigger || "Curiosity",
          whyItPerformed: doc.agentAnalysis.whyItPerformed || "",
          extractedKeywords: doc.agentAnalysis.extractedKeywords || [],
          recommendedAngle: doc.agentAnalysis.recommendedAngle || "",
        }
      : {
          isNoiseOrAd: false,
          worthinessScore: 75,
          coreTopic: "Trending Insight",
          hookPatternUsed: "Storytelling",
          emotionalTrigger: "Curiosity",
          whyItPerformed: "",
          extractedKeywords: [],
          recommendedAngle: "Fresh contrarian human perspective",
        };

    const result = await rewriteAndQueueAnalyzedPost({
      collectionId: req.collectionId,
      configKey: config.key,
      analyzedDocId: String(doc._id),
      originalText: doc.originalText,
      analysis,
      targetPlatform,
      targetLanguage: config.targetLanguage,
      targetTone: config.targetTone,
      autoPublish: false,
      autoGenerateReels: config.autoGenerateReels ?? true,
      highInteractionPolish: config.highInteractionMode ?? true,
      addLog: () => {},
    });

    return res.json(result);
  })
);

agentRouter.post("/run", async (req: ScopedRequest, res) => {
  let acquiredManualLock = false;
  const collectionId = req.collectionId;
  const configKey =
    collectionId && collectionId !== "default"
      ? getAutomationConfigKey(collectionId, Boolean(req.isDefaultCollection))
      : "default";
  try {
    const body = (req.body || {}) as {
      sourceId?: string;
      contentSourceMode?: "watchlist" | "local_trends" | "hybrid";
      trendArea?: string;
      trendLang?: "en" | "hi";
      trendWindow?: "1h" | "1d" | "7d";
      trendTopic?: string;
      trendSubreddit?: string;
      trendMinScore?: number;
      trendFallbackToWatchlist?: boolean;
      highInteractionMode?: boolean;
      maxPostsPerRun?: number;
      forceAutoPublish?: boolean;
      publishPlatforms?: PublishTargetPlatform[];
      autoGenerateReels?: boolean;
      targetLanguage?: ContentLanguage;
      targetTone?: string;
      pastedPost?: {
        sourceName?: string;
        platform: WatchlistPlatform;
        text: string;
        originalUrl?: string;
      };
    };

    if (
      body.pastedPost &&
      !body.pastedPost.text?.trim() &&
      !body.pastedPost.originalUrl?.trim()
    ) {
      return res
        .status(400)
        .json({ error: "Please paste post text or a post URL to run the agent." });
    }

    if (!body.pastedPost && isMongoConfigured()) {
      await connectToDatabase();
      const locked = await AutomationConfig.findOneAndUpdate(
        { key: configKey, isRunning: false },
        {
          $set: {
            isRunning: true,
            stopRequested: false,
            liveStage: "fetching",
            liveProgress: 5,
            liveMessage: "Initializing automation run...",
            ...(collectionId && collectionId !== "default" ? { collectionId } : {}),
          },
        },
        { new: true }
      ).lean();

      if (!locked) {
        const existing = await AutomationConfig.findOne({ key: configKey }).lean();
        if (existing?.isRunning) {
          return res.status(409).json({
            error:
              "An automation run is already in progress for this account collection.",
          });
        }
      } else {
        acquiredManualLock = true;
      }
    }

    const savedCfg = isMongoConfigured()
      ? await getOrCreateAutomationConfig(collectionId).catch(() => null)
      : null;
    const effectivePlatforms = normalizePublishPlatforms(
      body.publishPlatforms ?? savedCfg?.publishPlatforms,
      ["facebook"]
    );

    const effectiveSourceMode =
      body.sourceId
        ? "watchlist"
        : body.contentSourceMode || savedCfg?.contentSourceMode || "watchlist";

    const log = await runAgentPipeline({
      collectionId,
      configKey,
      triggerType: "manual",
      sourceId: body.sourceId,
      contentSourceMode: effectiveSourceMode,
      trendConfig: {
        area: body.trendArea?.trim() || savedCfg?.trendArea || "India",
        lang:
          body.trendLang === "en" || body.trendLang === "hi"
            ? body.trendLang
            : savedCfg?.trendLang === "en"
              ? "en"
              : "hi",
        window:
          body.trendWindow === "1h" ||
          body.trendWindow === "1d" ||
          body.trendWindow === "7d"
            ? body.trendWindow
            : savedCfg?.trendWindow || "1d",
        topic: body.trendTopic ?? savedCfg?.trendTopic ?? "",
        subreddit: body.trendSubreddit ?? savedCfg?.trendSubreddit ?? "",
        minScore: Number(body.trendMinScore ?? savedCfg?.trendMinScore ?? 60),
        fallbackToWatchlist:
          typeof body.trendFallbackToWatchlist === "boolean"
            ? body.trendFallbackToWatchlist
            : (savedCfg?.trendFallbackToWatchlist ?? true),
      },
      highInteractionMode:
        body.highInteractionMode ?? savedCfg?.highInteractionMode ?? true,
      maxPostsPerRun: body.maxPostsPerRun ?? savedCfg?.maxPostsPerRun,
      forceAutoPublish:
        body.forceAutoPublish ?? savedCfg?.forceAutoPublish ?? false,
      publishPlatforms: effectivePlatforms,
      autoGenerateReels:
        body.autoGenerateReels ?? savedCfg?.autoGenerateReels ?? true,
      targetLanguage: body.targetLanguage ?? savedCfg?.targetLanguage,
      targetTone: body.targetTone ?? savedCfg?.targetTone,
      pastedPost: body.pastedPost,
    });

    if (!body.pastedPost) {
      await recordManualRunTimestamp(
        `Manual: ${log?.status ?? "completed"} · New: ${
          log?.newPostsFound ?? 0
        } · Rewritten: ${log?.postsGenerated ?? 0} · Auto-Posted: ${
          log?.postsAutoPublished ?? 0
        }`,
        collectionId
      ).catch(() => {});
    }

    return res.json({ runLog: log });
  } catch (err) {
    if (acquiredManualLock) {
      await AutomationConfig.findOneAndUpdate(
        { key: configKey },
        { $set: { isRunning: false } }
      ).catch(() => {});
    }
    return sendApiError(res, err, "Agent run failed");
  }
});

agentRouter.get(
  "/sources",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured()) {
      return res.json({ sources: [], dbConfigured: false });
    }
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};
    const sources = await TrackedSource.find(scope)
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ sources, dbConfigured: true });
  })
);

agentRouter.post(
  "/sources",
  asyncHandler(async (req: ScopedRequest, res) => {
    await connectToDatabase();
    const collectionId = req.collectionId;
    const scope = collectionId ? { collectionId } : {};
    const body = (req.body || {}) as {
      bulkUrls?: string[];
      name?: string;
      platform?: WatchlistPlatform;
      profileUrl?: string;
      handle?: string;
      category?: string;
      isActive?: boolean;
      autoRewrite?: boolean;
      autoPublish?: boolean;
      publishPlatforms?: PublishTargetPlatform[];
      minWorthinessScore?: number;
      checkIntervalHours?: number;
    };

    if (Array.isArray(body.bulkUrls) && body.bulkUrls.length > 0) {
      const cleanedUrls = Array.from(
        new Set(body.bulkUrls.map((u) => u.trim()).filter(Boolean))
      );
      const createdSources = [];

      for (const rawUrl of cleanedUrls) {
        const normalizedUrl = rawUrl.startsWith("http")
          ? rawUrl
          : `https://${rawUrl}`;
        const platform = detectPlatformFromUrl(normalizedUrl);
        const name = deriveSourceName(normalizedUrl);
        const handle = extractHandle(normalizedUrl, name);

        const existing = await TrackedSource.findOne({
          ...scope,
          profileUrl: normalizedUrl,
        }).lean();
        if (existing) {
          createdSources.push(existing);
          continue;
        }

        const doc = await TrackedSource.create({
          ...(collectionId ? { collectionId } : {}),
          name,
          platform,
          profileUrl: normalizedUrl,
          handle,
          category: body.category?.trim() || "General",
          isActive: body.isActive ?? true,
          autoRewrite: body.autoRewrite ?? true,
          autoPublish: body.autoPublish ?? true,
          minWorthinessScore: Math.max(
            0,
            Math.min(100, Number(body.minWorthinessScore ?? 65))
          ),
          checkIntervalHours: Math.max(
            1,
            Math.min(168, Number(body.checkIntervalHours ?? 6))
          ),
        });
        createdSources.push(doc.toObject());
      }

      return res.status(201).json({ sources: createdSources });
    }

    if (!body.name?.trim() || !body.profileUrl?.trim()) {
      return res
        .status(400)
        .json({ error: "Name and profileUrl are required." });
    }

    const platform = body.platform || detectPlatformFromUrl(body.profileUrl.trim());
    const handle =
      body.handle?.trim().replace(/^@/, "") ||
      extractHandle(body.profileUrl.trim(), body.name);

    const created = await TrackedSource.create({
      ...(collectionId ? { collectionId } : {}),
      name: body.name.trim(),
      platform,
      profileUrl: body.profileUrl.trim(),
      handle,
      category: body.category?.trim() || "General",
      isActive: body.isActive ?? true,
      autoRewrite: body.autoRewrite ?? true,
      autoPublish: body.autoPublish ?? false,
      ...(Array.isArray(body.publishPlatforms)
        ? {
            publishPlatforms: normalizePublishPlatforms(body.publishPlatforms, [
              "facebook",
            ]),
          }
        : {}),
      minWorthinessScore: Math.max(
        0,
        Math.min(100, Number(body.minWorthinessScore ?? 70))
      ),
      checkIntervalHours: Math.max(
        1,
        Math.min(168, Number(body.checkIntervalHours ?? 6))
      ),
    });

    return res.status(201).json({ source: created.toObject() });
  })
);

agentRouter.patch(
  "/sources/:id",
  asyncHandler(async (req: ScopedRequest, res) => {
    const { id } = req.params;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const body = (req.body || {}) as Record<string, unknown>;
    const allowedPatch: Record<string, unknown> = {};

    if (typeof body.isActive === "boolean") allowedPatch.isActive = body.isActive;
    if (typeof body.autoRewrite === "boolean") {
      allowedPatch.autoRewrite = body.autoRewrite;
    }
    if (typeof body.autoPublish === "boolean") {
      allowedPatch.autoPublish = body.autoPublish;
    }
    if (Array.isArray(body.publishPlatforms)) {
      allowedPatch.publishPlatforms = normalizePublishPlatforms(
        body.publishPlatforms,
        ["facebook"]
      );
    }
    if (typeof body.minWorthinessScore === "number") {
      allowedPatch.minWorthinessScore = Math.max(
        0,
        Math.min(100, body.minWorthinessScore)
      );
    }
    if (typeof body.checkIntervalHours === "number") {
      allowedPatch.checkIntervalHours = Math.max(
        1,
        Math.min(168, body.checkIntervalHours)
      );
    }
    if (typeof body.name === "string" && body.name.trim()) {
      allowedPatch.name = body.name.trim();
    }
    if (typeof body.category === "string" && body.category.trim()) {
      allowedPatch.category = body.category.trim();
    }
    if (typeof body.profileUrl === "string" && body.profileUrl.trim()) {
      allowedPatch.profileUrl = body.profileUrl.trim();
    }
    if (typeof body.handle === "string" && body.handle.trim()) {
      allowedPatch.handle = body.handle.trim().replace(/^@/, "");
    }

    const updated = await TrackedSource.findOneAndUpdate(
      { _id: id, ...scope },
      allowedPatch,
      { new: true }
    ).lean();

    if (!updated) {
      return res.status(404).json({ error: "Tracked source not found." });
    }

    return res.json({ source: updated });
  })
);

agentRouter.delete(
  "/sources/:id",
  asyncHandler(async (req: ScopedRequest, res) => {
    const id = String(req.params.id || "");
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const result = await deleteTrackedSourceAndRelations(id, scope);
    if (!result.deleted) {
      return res.status(404).json({ error: "Tracked source not found." });
    }

    return res.json({
      deleted: true,
      id,
      deletedAnalyzedCount: result.deletedAnalyzedCount,
      deletedGeneratedCount: result.deletedGeneratedCount,
      removedFilesCount: result.removedFilesCount,
    });
  })
);
