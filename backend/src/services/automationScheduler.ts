import type {
  ContentLanguage,
  PublishTargetPlatform,
} from "../shared/constants";
import { isGeminiConfigured } from "../ai/genai";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import {
  AutomationConfig,
  type IAutomationConfig,
  type LiveAutomationStage,
} from "../models/AutomationConfig";
import { runAgentPipeline } from "./agentOrchestrator";
import { normalizePublishPlatforms } from "./multiPlatformPublisher";

declare global {
  var _postLokSchedulerTimer: ReturnType<typeof setInterval> | undefined;
  var _postLokTickInFlight: boolean | undefined;
}

export interface AutomationConfigPlain {
  key: string;
  isEnabled: boolean;
  intervalMinutes: number;
  targetLanguage: ContentLanguage;
  targetTone: string;
  highInteractionMode: boolean;
  forceAutoPublish: boolean;
  publishPlatforms: PublishTargetPlatform[];
  autoGenerateReels: boolean;
  maxPostsPerRun: number;
  isRunning: boolean;
  liveStage: LiveAutomationStage;
  liveProgress: number;
  liveMessage: string;
  lastRunAt?: Date | null;
  nextRunAt?: Date | null;
  lastRunSummary?: string;
}

export async function getOrCreateAutomationConfig(): Promise<AutomationConfigPlain> {
  await connectToDatabase();
  const doc = await AutomationConfig.findOneAndUpdate(
    { key: "default" },
    { $setOnInsert: { key: "default" } },
    { upsert: true, new: true }
  ).lean();

  if (!doc) {
    return {
      key: "default",
      isEnabled: false,
      intervalMinutes: 0,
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
    };
  }

  return {
    ...(doc as unknown as AutomationConfigPlain),
    publishPlatforms: normalizePublishPlatforms(
      (doc as unknown as { publishPlatforms?: unknown }).publishPlatforms,
      ["facebook"]
    ),
    autoGenerateReels:
      typeof (doc as unknown as { autoGenerateReels?: boolean }).autoGenerateReels ===
      "boolean"
        ? (doc as unknown as { autoGenerateReels: boolean }).autoGenerateReels
        : true,
  };
}

export async function updateAutomationConfig(patch: {
  action?: "pause" | "resume" | "stop";
  isEnabled?: boolean;
  intervalMinutes?: number;
  targetLanguage?: ContentLanguage;
  targetTone?: string;
  highInteractionMode?: boolean;
  forceAutoPublish?: boolean;
  publishPlatforms?: PublishTargetPlatform[];
  autoGenerateReels?: boolean;
  maxPostsPerRun?: number;
}) {
  await connectToDatabase();
  const current = await getOrCreateAutomationConfig();

  if (patch.action === "stop") {
    const stopped = await AutomationConfig.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          stopRequested: true,
          isEnabled: false,
          isRunning: false,
          nextRunAt: null,
          liveStage: "idle",
          liveProgress: 0,
          liveMessage: "Stopped by user.",
        },
      },
      { new: true, upsert: true }
    ).lean();
    return stopped;
  }

  if (patch.action === "pause") {
    const paused = await AutomationConfig.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          isEnabled: false,
          nextRunAt: null,
        },
      },
      { new: true, upsert: true }
    ).lean();
    return paused;
  }

  if (patch.action === "resume") {
    const mins = Math.max(1, current.intervalMinutes || 15);
    const resumed = await AutomationConfig.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          isEnabled: true,
          stopRequested: false,
          intervalMinutes: mins,
          nextRunAt: new Date(Date.now() + mins * 60 * 1000),
        },
      },
      { new: true, upsert: true }
    ).lean();
    ensureSchedulerRunning();
    return resumed;
  }

  const nextInterval =
    typeof patch.intervalMinutes === "number"
      ? Math.max(0, Math.min(10080, Math.round(patch.intervalMinutes)))
      : current.intervalMinutes;

  const isEnabled =
    typeof patch.isEnabled === "boolean"
      ? patch.isEnabled && nextInterval > 0
      : typeof patch.intervalMinutes === "number"
        ? nextInterval > 0
        : current.isEnabled && nextInterval > 0;

  let nextRunAt = current.nextRunAt ? new Date(current.nextRunAt) : null;

  if (!isEnabled) {
    nextRunAt = null;
  } else if (
    typeof patch.intervalMinutes === "number" &&
    patch.intervalMinutes !== current.intervalMinutes
  ) {
    nextRunAt = new Date(Date.now() + nextInterval * 60 * 1000);
  } else if (!nextRunAt) {
    nextRunAt = new Date(Date.now() + nextInterval * 60 * 1000);
  }

  const { action: _ignoredAction, publishPlatforms: rawPlatforms, ...dbPatch } = patch;
  void _ignoredAction;

  const normalizedPlatforms =
    rawPlatforms !== undefined
      ? normalizePublishPlatforms(rawPlatforms, ["facebook"])
      : undefined;

  const updated = await AutomationConfig.findOneAndUpdate(
    { key: "default" },
    {
      ...dbPatch,
      ...(normalizedPlatforms ? { publishPlatforms: normalizedPlatforms } : {}),
      intervalMinutes: nextInterval,
      isEnabled,
      stopRequested: false,
      nextRunAt,
    },
    { new: true, upsert: true }
  ).lean();

  ensureSchedulerRunning();
  return updated;
}

export async function recordManualRunTimestamp(summary: string) {
  if (!isMongoConfigured()) return;
  await connectToDatabase();
  const current = await getOrCreateAutomationConfig();
  const now = new Date();
  const nextRunAt =
    current.isEnabled && current.intervalMinutes > 0
      ? new Date(now.getTime() + current.intervalMinutes * 60 * 1000)
      : null;

  await AutomationConfig.findOneAndUpdate(
    { key: "default" },
    {
      lastRunAt: now,
      nextRunAt,
      lastRunSummary: summary,
      isRunning: false,
    }
  );
}

export async function checkAndRunDueAutomation(): Promise<{
  ran: boolean;
  summary?: string;
}> {
  if (global._postLokTickInFlight) {
    return { ran: false };
  }
  if (!isMongoConfigured() || !isGeminiConfigured()) {
    return { ran: false };
  }

  global._postLokTickInFlight = true;
  try {
    await connectToDatabase();
    const now = new Date();

    // Reset stale lock if a prior run crashed > 15 minutes ago
    const staleBefore = new Date(now.getTime() - 15 * 60 * 1000);
    await AutomationConfig.updateMany(
      { key: "default", isRunning: true, updatedAt: { $lt: staleBefore } },
      { $set: { isRunning: false } }
    );

    // Atomically acquire lock only if enabled and due
    const locked = (await AutomationConfig.findOneAndUpdate(
      {
        key: "default",
        isEnabled: true,
        intervalMinutes: { $gt: 0 },
        isRunning: false,
        $or: [{ nextRunAt: { $lte: now } }, { nextRunAt: null }],
      },
      { $set: { isRunning: true, stopRequested: false } },
      { new: true }
    ).lean()) as IAutomationConfig | null;

    if (!locked) {
      return { ran: false };
    }

    let summary = "Completed";
    try {
      const log = await runAgentPipeline({
        triggerType: "cron",
        highInteractionMode: locked.highInteractionMode,
        maxPostsPerRun: locked.maxPostsPerRun,
        forceAutoPublish: locked.forceAutoPublish,
        publishPlatforms: normalizePublishPlatforms(locked.publishPlatforms, ["facebook"]),
        autoGenerateReels: locked.autoGenerateReels ?? true,
        targetLanguage: locked.targetLanguage,
        targetTone: locked.targetTone,
      });

      summary = `Status: ${log?.status ?? "completed"} · New: ${
        log?.newPostsFound ?? 0
      } · Rewritten: ${log?.postsGenerated ?? 0} · Auto-Posted: ${
        log?.postsAutoPublished ?? 0
      }`;
    } catch (err) {
      summary = `Error: ${err instanceof Error ? err.message : "Run failed"}`;
    } finally {
      const finishedAt = new Date();
      const nextRunAt = new Date(
        finishedAt.getTime() + Math.max(1, locked.intervalMinutes) * 60 * 1000
      );
      await AutomationConfig.findOneAndUpdate(
        { key: "default" },
        {
          isRunning: false,
          lastRunAt: finishedAt,
          nextRunAt,
          lastRunSummary: summary,
        }
      );
    }

    return { ran: true, summary };
  } finally {
    global._postLokTickInFlight = false;
  }
}

/**
 * Starts a persistent background interval on the running server
 * so scheduled automation runs automatically without keeping /agent open.
 */
export function ensureSchedulerRunning() {
  if (global._postLokSchedulerTimer) return;

  global._postLokSchedulerTimer = setInterval(() => {
    void checkAndRunDueAutomation().catch(() => {});
  }, 30_000);
}

export function stopScheduler() {
  if (global._postLokSchedulerTimer) {
    clearInterval(global._postLokSchedulerTimer);
    global._postLokSchedulerTimer = undefined;
  }
}
