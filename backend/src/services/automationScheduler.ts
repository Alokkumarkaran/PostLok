import type {
  ContentLanguage,
  PublishTargetPlatform,
} from "../shared/constants";
import { isGeminiConfigured } from "../ai/genai";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { AccountCollection } from "../models/AccountCollection";
import {
  AutomationConfig,
  type AutomationContentSourceMode,
  type AutomationScheduleMode,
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

export const DEFAULT_AUTOMATION_TIMEZONE = "Asia/Kolkata";

export interface AutomationConfigPlain {
  key: string;
  collectionId?: string | null;
  isEnabled: boolean;
  scheduleMode: AutomationScheduleMode;
  contentSourceMode: AutomationContentSourceMode;
  trendArea: string;
  trendLang: "en" | "hi";
  trendWindow: "1h" | "1d" | "7d";
  trendTopic: string;
  trendSubreddit: string;
  trendMinScore: number;
  trendFallbackToWatchlist: boolean;
  intervalMinutes: number;
  dailyTimes: string[];
  timezone: string;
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

export function normalizeDailyTimes(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const valid = new Set<string>();
  for (const item of input) {
    if (typeof item !== "string") continue;
    const match = item.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) continue;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      valid.add(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    }
  }
  return Array.from(valid).sort().slice(0, 12);
}

export function normalizeTimezone(raw?: string | null): string {
  const candidate = (raw || "").trim() || DEFAULT_AUTOMATION_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_AUTOMATION_TIMEZONE;
  }
}

function getTimeZoneDateParts(
  date: Date,
  timeZone: string
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const lookup = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value || 0);

  return {
    year: lookup("year"),
    month: lookup("month"),
    day: lookup("day"),
    hour: lookup("hour") % 24,
    minute: lookup("minute"),
    second: lookup("second"),
  };
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const p = getTimeZoneDateParts(date, timeZone);
  const asUtcMs = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
    0
  );
  const alignedSecMs = Math.floor(date.getTime() / 1000) * 1000;
  return asUtcMs - alignedSecMs;
}

/**
 * Computes the next UTC Date corresponding to the earliest upcoming `HH:mm` slot
 * in `timezone` (defaulting to Indian Standard Time `Asia/Kolkata`).
 */
export function getNextDailyTimeUtc(
  dailyTimes: string[],
  timezone = DEFAULT_AUTOMATION_TIMEZONE,
  afterDate = new Date()
): Date | null {
  const slots = normalizeDailyTimes(dailyTimes);
  if (slots.length === 0) return null;

  const tz = normalizeTimezone(timezone);
  const nowParts = getTimeZoneDateParts(afterDate, tz);
  const baseOffsetMs = getTimeZoneOffsetMs(afterDate, tz);
  const minThresholdMs = afterDate.getTime() + 5000;

  let earliestMs: number | null = null;

  for (const dayOffset of [0, 1, 2]) {
    for (const slot of slots) {
      const [hStr, mStr] = slot.split(":");
      const targetUtcLocalMs = Date.UTC(
        nowParts.year,
        nowParts.month - 1,
        nowParts.day + dayOffset,
        Number(hStr),
        Number(mStr),
        0,
        0
      );

      // 2-pass offset refinement handles any DST shifts accurately
      const approxUtc = new Date(targetUtcLocalMs - baseOffsetMs);
      const refinedOffsetMs = getTimeZoneOffsetMs(approxUtc, tz);
      const exactUtcMs = targetUtcLocalMs - refinedOffsetMs;

      if (exactUtcMs > minThresholdMs) {
        if (earliestMs === null || exactUtcMs < earliestMs) {
          earliestMs = exactUtcMs;
        }
      }
    }
    if (earliestMs !== null) break;
  }

  return earliestMs !== null ? new Date(earliestMs) : null;
}

export function computeNextRunAt(
  cfg: {
    isEnabled: boolean;
    scheduleMode?: AutomationScheduleMode;
    intervalMinutes: number;
    dailyTimes?: string[];
    timezone?: string;
  },
  fromDate = new Date()
): Date | null {
  if (!cfg.isEnabled) return null;
  if (cfg.scheduleMode === "daily_times") {
    return getNextDailyTimeUtc(
      cfg.dailyTimes || [],
      cfg.timezone || DEFAULT_AUTOMATION_TIMEZONE,
      fromDate
    );
  }
  if (cfg.intervalMinutes > 0) {
    return new Date(fromDate.getTime() + cfg.intervalMinutes * 60 * 1000);
  }
  return null;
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
  const updateOp: Record<string, unknown> = {
    $setOnInsert: identity.isDefault
      ? { key: identity.key }
      : { key: identity.key, collectionId: identity.collectionId },
  };
  if (identity.isDefault) {
    updateOp.$set = { collectionId: identity.collectionId };
  }

  const doc = await AutomationConfig.findOneAndUpdate(
    { key: identity.key },
    updateOp,
    { upsert: true, new: true }
  ).lean();

  if (!doc) {
    return {
      key: identity.key,
      collectionId: identity.collectionId,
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
      timezone: DEFAULT_AUTOMATION_TIMEZONE,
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

  const raw = doc as unknown as Partial<AutomationConfigPlain>;
  return {
    ...(doc as unknown as AutomationConfigPlain),
    collectionId: identity.collectionId,
    scheduleMode: raw.scheduleMode === "daily_times" ? "daily_times" : "interval",
    contentSourceMode:
      raw.contentSourceMode === "local_trends" || raw.contentSourceMode === "hybrid"
        ? raw.contentSourceMode
        : "watchlist",
    trendArea: (raw.trendArea || "India").trim(),
    trendLang: raw.trendLang === "en" ? "en" : "hi",
    trendWindow:
      raw.trendWindow === "1h" || raw.trendWindow === "7d" ? raw.trendWindow : "1d",
    trendTopic: (raw.trendTopic || "").trim(),
    trendSubreddit: (raw.trendSubreddit || "").trim(),
    trendMinScore:
      typeof raw.trendMinScore === "number" ? raw.trendMinScore : 60,
    trendFallbackToWatchlist:
      typeof raw.trendFallbackToWatchlist === "boolean"
        ? raw.trendFallbackToWatchlist
        : true,
    dailyTimes: normalizeDailyTimes(raw.dailyTimes),
    timezone: normalizeTimezone(raw.timezone),
    publishPlatforms: normalizePublishPlatforms(raw.publishPlatforms, ["facebook"]),
    autoGenerateReels:
      typeof raw.autoGenerateReels === "boolean" ? raw.autoGenerateReels : true,
  };
}

export async function updateAutomationConfig(
  patch: {
    action?: "pause" | "resume" | "stop";
    isEnabled?: boolean;
    scheduleMode?: AutomationScheduleMode;
    contentSourceMode?: AutomationContentSourceMode;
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
    if (current.scheduleMode === "daily_times" && current.dailyTimes.length > 0) {
      const nextDailyRun = getNextDailyTimeUtc(
        current.dailyTimes,
        current.timezone,
        new Date()
      );
      const resumed = await AutomationConfig.findOneAndUpdate(
        { key: identity.key },
        {
          $set: {
            collectionId: identity.collectionId,
            isEnabled: true,
            stopRequested: false,
            scheduleMode: "daily_times",
            nextRunAt: nextDailyRun,
          },
        },
        { new: true, upsert: true }
      ).lean();
      ensureSchedulerRunning();
      return resumed;
    }

    const mins = Math.max(1, current.intervalMinutes || 15);
    const resumed = await AutomationConfig.findOneAndUpdate(
      { key: identity.key },
      {
        $set: {
          collectionId: identity.collectionId,
          isEnabled: true,
          stopRequested: false,
          scheduleMode: "interval",
          intervalMinutes: mins,
          nextRunAt: new Date(Date.now() + mins * 60 * 1000),
        },
      },
      { new: true, upsert: true }
    ).lean();
    ensureSchedulerRunning();
    return resumed;
  }

  const nextScheduleMode: AutomationScheduleMode =
    patch.scheduleMode === "daily_times" || patch.scheduleMode === "interval"
      ? patch.scheduleMode
      : current.scheduleMode;

  const nextInterval =
    typeof patch.intervalMinutes === "number"
      ? Math.max(0, Math.min(10080, Math.round(patch.intervalMinutes)))
      : current.intervalMinutes;

  const nextDailyTimes =
    patch.dailyTimes !== undefined
      ? normalizeDailyTimes(patch.dailyTimes)
      : current.dailyTimes;

  const nextTimezone =
    patch.timezone !== undefined
      ? normalizeTimezone(patch.timezone)
      : current.timezone;

  let isEnabled = false;
  if (nextScheduleMode === "daily_times") {
    isEnabled =
      typeof patch.isEnabled === "boolean"
        ? patch.isEnabled && nextDailyTimes.length > 0
        : patch.dailyTimes !== undefined || patch.scheduleMode === "daily_times"
          ? nextDailyTimes.length > 0
          : current.isEnabled && nextDailyTimes.length > 0;
  } else {
    isEnabled =
      typeof patch.isEnabled === "boolean"
        ? patch.isEnabled && nextInterval > 0
        : typeof patch.intervalMinutes === "number" || patch.scheduleMode === "interval"
          ? nextInterval > 0
          : current.isEnabled && nextInterval > 0;
  }

  let nextRunAt = current.nextRunAt ? new Date(current.nextRunAt) : null;

  if (!isEnabled) {
    nextRunAt = null;
  } else if (nextScheduleMode === "daily_times") {
    const dailyChanged =
      patch.scheduleMode !== undefined ||
      patch.dailyTimes !== undefined ||
      patch.timezone !== undefined ||
      patch.isEnabled === true ||
      !nextRunAt;
    if (dailyChanged) {
      nextRunAt = getNextDailyTimeUtc(nextDailyTimes, nextTimezone, new Date());
    }
  } else if (
    patch.scheduleMode !== undefined ||
    (typeof patch.intervalMinutes === "number" &&
      patch.intervalMinutes !== current.intervalMinutes) ||
    patch.isEnabled === true ||
    !nextRunAt
  ) {
    nextRunAt = new Date(Date.now() + nextInterval * 60 * 1000);
  }

  const {
    action: _ignoredAction,
    publishPlatforms: rawPlatforms,
    dailyTimes: _ignoredDailyTimes,
    timezone: _ignoredTimezone,
    scheduleMode: _ignoredMode,
    contentSourceMode: rawContentSourceMode,
    trendArea: rawTrendArea,
    trendLang: rawTrendLang,
    trendWindow: rawTrendWindow,
    trendTopic: rawTrendTopic,
    trendSubreddit: rawTrendSubreddit,
    trendMinScore: rawTrendMinScore,
    trendFallbackToWatchlist: rawTrendFallback,
    ...rawDbPatch
  } = patch;
  void _ignoredAction;
  void _ignoredDailyTimes;
  void _ignoredTimezone;
  void _ignoredMode;

  const normalizedPlatforms =
    rawPlatforms !== undefined
      ? normalizePublishPlatforms(rawPlatforms, ["facebook"])
      : undefined;

  const normalizedSourcePatch: Record<string, unknown> = {};
  if (
    rawContentSourceMode === "watchlist" ||
    rawContentSourceMode === "local_trends" ||
    rawContentSourceMode === "hybrid"
  ) {
    normalizedSourcePatch.contentSourceMode = rawContentSourceMode;
  }
  if (typeof rawTrendArea === "string") {
    normalizedSourcePatch.trendArea = rawTrendArea.trim() || "India";
  }
  if (rawTrendLang === "en" || rawTrendLang === "hi") {
    normalizedSourcePatch.trendLang = rawTrendLang;
  }
  if (rawTrendWindow === "1h" || rawTrendWindow === "1d" || rawTrendWindow === "7d") {
    normalizedSourcePatch.trendWindow = rawTrendWindow;
  }
  if (typeof rawTrendTopic === "string") {
    normalizedSourcePatch.trendTopic = rawTrendTopic.trim();
  }
  if (typeof rawTrendSubreddit === "string") {
    normalizedSourcePatch.trendSubreddit = rawTrendSubreddit
      .trim()
      .replace(/^https?:\/\/(www\.)?reddit\.com\/r\//i, "")
      .replace(/^\/?r\//i, "")
      .replace(/[^a-zA-Z0-9_]/g, "");
  }
  if (typeof rawTrendMinScore === "number" && Number.isFinite(rawTrendMinScore)) {
    normalizedSourcePatch.trendMinScore = Math.max(
      0,
      Math.min(100, Math.round(rawTrendMinScore))
    );
  }
  if (typeof rawTrendFallback === "boolean") {
    normalizedSourcePatch.trendFallbackToWatchlist = rawTrendFallback;
  }

  const updated = await AutomationConfig.findOneAndUpdate(
    { key: identity.key },
    {
      $setOnInsert: { key: identity.key },
      $set: {
        ...rawDbPatch,
        ...normalizedSourcePatch,
        collectionId: identity.collectionId,
        ...(normalizedPlatforms ? { publishPlatforms: normalizedPlatforms } : {}),
        scheduleMode: nextScheduleMode,
        intervalMinutes: nextInterval,
        dailyTimes: nextDailyTimes,
        timezone: nextTimezone,
        isEnabled,
        stopRequested: false,
        nextRunAt,
      },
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
  const nextRunAt = computeNextRunAt(current, now);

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
        isRunning: false,
        $and: [
          {
            $or: [
              { scheduleMode: "daily_times", "dailyTimes.0": { $exists: true } },
              { intervalMinutes: { $gt: 0 } },
            ],
          },
          { $or: [{ nextRunAt: { $lte: now } }, { nextRunAt: null }] },
        ],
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
        contentSourceMode: locked.contentSourceMode || "watchlist",
        trendConfig: {
          area: locked.trendArea || "India",
          lang: locked.trendLang === "en" ? "en" : "hi",
          window:
            locked.trendWindow === "1h" || locked.trendWindow === "7d"
              ? locked.trendWindow
              : "1d",
          topic: locked.trendTopic || "",
          subreddit: locked.trendSubreddit || "",
          minScore: Number(locked.trendMinScore ?? 60),
          fallbackToWatchlist: locked.trendFallbackToWatchlist ?? true,
        },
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
      const nextRunAt = computeNextRunAt(
        {
          isEnabled: true,
          scheduleMode:
            locked.scheduleMode === "daily_times" ? "daily_times" : "interval",
          intervalMinutes: locked.intervalMinutes,
          dailyTimes: locked.dailyTimes,
          timezone: locked.timezone,
        },
        finishedAt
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
