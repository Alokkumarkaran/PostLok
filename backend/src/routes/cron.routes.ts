import { Router } from "express";
import { runAgentPipeline } from "../services/agentOrchestrator";
import {
  getOrCreateAutomationConfig,
  recordManualRunTimestamp,
} from "../services/automationScheduler";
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

    const config = await getOrCreateAutomationConfig();

    const log = await runAgentPipeline({
      triggerType: "cron",
      onlyDueSources: false,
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
      } · Auto-Posted: ${log?.postsAutoPublished ?? 0}`
    );

    return res.json({ ok: true, runLog: log });
  })
);
