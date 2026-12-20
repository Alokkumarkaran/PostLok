import type {
  ContentLanguage,
  PublishTargetPlatform,
} from "../shared/constants";
import { isGeminiConfigured } from "../ai/genai";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { AccountCollection } from "../models/AccountCollection";
import {
  AutomationConfig,
  type IAutomationConfig,
  type LiveAutomationStage,
} from "../models/AutomationConfig";
import { runAgentPipeline } from "./agentOrchestrator";
import {
  ensureDefaultCollection,
  getAutomationConfigKey,
  isValidObjectId,
} from "./collectionService";
import { normalizePublishPlatforms } from "./multiPlatformPublisher";

declare global {
  var _postLokSchedulerTimer: ReturnType<typeof setInterval> | undefined;
  var _postLokTicksInFlight: Set<string> | undefined;
}

export interface AutomationConfigPlain {
  key: string;
  collectionId?: string | null;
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

async function resolveConfigIdentity(collectionId?: string | null): Promise<{
  key: string;
  collectionId: string;
  isDefault: boolean;
}> {
  await connectToDatabase();
  if (collectionId && collectionId !== "default" && isValidObjectId(collectionId)) {
    const col = await AccountCollection.findById(collectionId)
      .select("_id isDefault")
      .lean();
    if (col) {
      const id = String(col._id);
      return {
        key: getAutomationConfigKey(id, Boolean(col.isDefault)),
        collectionId: id,
        isDefault: Boolean(col.isDefault),
      };
    }
  }
  const def = await ensureDefaultCollection();
  const defId = String(def._id);
  return {
    key: getAutomationConfigKey(defId, true),
    collectionId: defId,
    isDefault: true,
  };
}

export async function getOrCreateAutomationConfig(
  collectionId?: string | null
): Promise<AutomationConfigPlain> {
  const identity = await resolveConfigIdentity(collectionId);
  const doc = await AutomationConfig.findOneAndUpdate(
    { key: identity.key },
    {
      $setOnInsert: {
        key: identity.key,
        collectionId: identity.collectionId,
      },
      ...(identity.isDefault ? { $set: { collectionId: identity.collectionId } } : {}),
    },
    { upsert: true, new: true }
  ).lean();

  if (!doc) {
    return {
      key: identity.key,
      collectionId: identity.collectionId,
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
    collectionId: identity.collectionId,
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

export async function updateAutomationConfig(
  patch: {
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
  },
  collectionId?: string | null
) {
  const identity = await resolveConfigIdentity(collectionId);
  const current = await getOrCreateAutomationConfig(identity.collectionId);

  if (patch.action === "stop") {
    const stopped = await AutomationConfig.findOneAndUpdate(
      { key: identity.key },
      {
        $set: {
          collectionId: identity.collectionId,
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
      { key: identity.key },
      {
        $set: {
          collectionId: identity.collectionId,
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
      { key: identity.key },
      {
        $set: {
          collectionId: identity.collectionId,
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
    { key: identity.key },
    {
      ...dbPatch,
      collectionId: identity.collectionId,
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

export async function recordManualRunTimestamp(
  summary: string,
  collectionId?: string | null
) {
  if (!isMongoConfigured()) return;
  const identity = await resolveConfigIdentity(collectionId);
  const current = await getOrCreateAutomationConfig(identity.collectionId);
  const now = new Date();
  const nextRunAt =
    current.isEnabled && current.intervalMinutes > 0
      ? new Date(now.getTime() + current.intervalMinutes * 60 * 1000)
      : null;

  await AutomationConfig.findOneAndUpdate(
    { key: identity.key },
    {
      collectionId: identity.collectionId,
      lastRunAt: now,
      nextRunAt,
      lastRunSummary: summary,
      isRunning: false,
    }
  );
}

function getTicksSet(): Set<string> {
  if (!global._postLokTicksInFlight) {
    global._postLokTicksInFlight = new Set<string>();
  }
  return global._postLokTicksInFlight;
}

async function checkAndRunSingleCollection(
  collectionId: string,
  configKey: string
): Promise<{ ran: boolean; summary?: string }> {
  const ticks = getTicksSet();
  if (ticks.has(configKey)) {
    return { ran: false };
  }
  ticks.add(configKey);

  try {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - 15 * 60 * 1000);
    await AutomationConfig.updateMany(
      { key: configKey, isRunning: true, updatedAt: { $lt: staleBefore } },
      { $set: { isRunning: false } }
    );

    const locked = (await AutomationConfig.findOneAndUpdate(
      {
        key: configKey,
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
        collectionId,
        configKey,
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
        { key: configKey },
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
    ticks.delete(configKey);
  }
}

export async function checkAndRunDueAutomation(
  collectionId?: string | null
): Promise<{
  ran: boolean;
  summary?: string;
}> {
  if (!isMongoConfigured() || !isGeminiConfigured()) {
    return { ran: false };
  }

  await connectToDatabase();

  if (collectionId) {
    const identity = await resolveConfigIdentity(collectionId);
    return checkAndRunSingleCollection(identity.collectionId, identity.key);
  }

  // Sweep all enabled account collections independently
  const def = await ensureDefaultCollection();
  const collections = await AccountCollection.find({})
    .select("_id isDefault")
    .lean();

  let anyRan = false;
  const summaries: string[] = [];

  for (const col of collections) {
    const id = String(col._id);
    const key = getAutomationConfigKey(id, Boolean(col.isDefault || id === String(def._id)));
    const result = await checkAndRunSingleCollection(id, key).catch(() => ({
      ran: false,
      summary: undefined,
    }));
    if (result.ran) {
      anyRan = true;
      if (result.summary) summaries.push(result.summary);
    }
  }

  return {
    ran: anyRan,
    summary: summaries.length > 0 ? summaries.join(" | ") : undefined,
  };
}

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
