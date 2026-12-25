import { Router } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { AccountCollection } from "../models/AccountCollection";
import { runAgentPipeline } from "../services/agentOrchestrator";
import {
  getOrCreateAutomationConfig,
  recordManualRunTimestamp,
} from "../services/automationScheduler";
import {
  ensureDefaultCollection,
  getAutomationConfigKey,
} from "../services/collectionService";
import { asyncHandler } from "../utils/apiHelpers";

export const cronRouter = Router();

cronRouter.all(
  "/agent",
  asyncHandler(async (req, res) => {
    const configuredSecret = process.env.CRON_SECRET?.trim();
    if (!configuredSecret) {
      return res
        .status(503)
        .json({ error: "CRON_SECRET is not configured on the backend server." });
    }

    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const cronHeader =
      (typeof req.headers["x-cron-secret"] === "string"
        ? req.headers["x-cron-secret"]
        : ""
      ).trim() || "";

    if (bearerToken !== configuredSecret && cronHeader !== configuredSecret) {
      return res.status(401).json({ error: "Unauthorized cron invocation." });
    }

    const requestedColId =
      typeof req.query.collectionId === "string" ? req.query.collectionId.trim() : "";

    if (requestedColId) {
      const config = await getOrCreateAutomationConfig(requestedColId);
      const log = await runAgentPipeline({
        collectionId: config.collectionId || requestedColId,
        configKey: config.key,
        triggerType: "cron",
        onlyDueSources: false,
        contentSourceMode: config.contentSourceMode || "watchlist",
        trendConfig: {
          area: config.trendArea || "India",
          lang: config.trendLang === "en" ? "en" : "hi",
          window: config.trendWindow || "1d",
          topic: config.trendTopic || "",
          subreddit: config.trendSubreddit || "",
          minScore: config.trendMinScore ?? 60,
          fallbackToWatchlist: config.trendFallbackToWatchlist ?? true,
        },
        highInteractionMode: config.highInteractionMode,
        maxPostsPerRun: config.maxPostsPerRun,
        forceAutoPublish: config.forceAutoPublish,
        publishPlatforms: config.publishPlatforms,
        autoGenerateReels: config.autoGenerateReels ?? true,
        targetLanguage: config.targetLanguage,
        targetTone: config.targetTone,
      });

      await recordManualRunTimestamp(
        `Cron: ${log?.status ?? "completed"} · Rewritten: ${
          log?.postsGenerated ?? 0
        } · Auto-Posted: ${log?.postsAutoPublished ?? 0}`,
        config.collectionId || requestedColId
      );

      return res.json({ ok: true, runLog: log });
    }

    // Run for all collections with automation enabled (or default if none enabled)
    if (!isMongoConfigured()) {
      return res.json({ ok: true, results: [] });
    }
    await connectToDatabase();
    const def = await ensureDefaultCollection();
    const allCols = await AccountCollection.find({}).select("_id isDefault").lean();
    const results = [];

    for (const col of allCols) {
      const id = String(col._id);
      const config = await getOrCreateAutomationConfig(id);
      if (!config.isEnabled && allCols.length > 1) {
        continue;
      }
      const configKey = getAutomationConfigKey(id, Boolean(col.isDefault || id === String(def._id)));
      const log = await runAgentPipeline({
        collectionId: id,
        configKey,
        triggerType: "cron",
        onlyDueSources: false,
        contentSourceMode: config.contentSourceMode || "watchlist",
        trendConfig: {
          area: config.trendArea || "India",
          lang: config.trendLang === "en" ? "en" : "hi",
          window: config.trendWindow || "1d",
          topic: config.trendTopic || "",
          subreddit: config.trendSubreddit || "",
          minScore: config.trendMinScore ?? 60,
          fallbackToWatchlist: config.trendFallbackToWatchlist ?? true,
        },
        highInteractionMode: config.highInteractionMode,
        maxPostsPerRun: config.maxPostsPerRun,
        forceAutoPublish: config.forceAutoPublish,
        publishPlatforms: config.publishPlatforms,
        autoGenerateReels: config.autoGenerateReels ?? true,
        targetLanguage: config.targetLanguage,
        targetTone: config.targetTone,
      });

      await recordManualRunTimestamp(
        `Cron: ${log?.status ?? "completed"} · Rewritten: ${
          log?.postsGenerated ?? 0
        } · Auto-Posted: ${log?.postsAutoPublished ?? 0}`,
        id
      );

      results.push({ collectionId: id, runLog: log });
    }

    return res.json({ ok: true, results, runLog: results[0]?.runLog });
  })
);
