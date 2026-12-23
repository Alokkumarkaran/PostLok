"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bot,
  Check,
  ClipboardPaste,
  Clock,
  Flame,
  History,
  Languages,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Square,
  Timer,
  X,
  Zap,
} from "lucide-react";
import { AnalyzedPostsTable } from "@frontend/components/agent/AnalyzedPostsTable";
import { AgentReelAssembler } from "@frontend/components/agent/AgentReelAssembler";
import { AgentRunLogs } from "@frontend/components/agent/AgentRunLogs";
import { PasteTestModal } from "@frontend/components/agent/PasteTestModal";
import { WatchlistManager } from "@frontend/components/agent/WatchlistManager";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { useConfirmDelete } from "@frontend/components/layout/ConfirmDeleteProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import { PlatformPublishSelector } from "@frontend/components/shared/PlatformPublishSelector";
import { WorkflowPipeline } from "@frontend/components/shared/WorkflowPipeline";
import { buildAutomationWorkflowNodes } from "@frontend/lib/workflowMappers";
import { apiFetch } from "@frontend/lib/apiClient";
import {
  LANGUAGES,
  type ContentLanguage,
  type PublishTargetPlatform,
  type WatchlistPlatform,
} from "@shared/constants";
import type {
  AgentRunLogDTO,
  AnalyzedSourcePostDTO,
  GeneratedPostDTO,
  TrackedSourceDTO,
} from "@shared/types";

type AgentTab = "autopilot" | "sources" | "feed" | "logs";

const AUTOMATION_TONES = [
  "Sharp & Conversational",
  "Warm Storyteller",
  "Calm Authority",
  "Bold Contrarian",
] as const;

const INTERVAL_PRESETS = [
  { label: "Off (Manual / Cron)", minutes: 0 },
  { label: "Every 5 min", minutes: 5 },
  { label: "Every 15 min", minutes: 15 },
  { label: "Every 30 min", minutes: 30 },
  { label: "Every 1 hour", minutes: 60 },
  { label: "Every 3 hours", minutes: 180 },
  { label: "Every 6 hours", minutes: 360 },
  { label: "Every 12 hours", minutes: 720 },
  { label: "Every 24 hours", minutes: 1440 },
] as const;

const DAILY_TIME_PRESETS = [
  { value: "08:00", label: "8:00 AM" },
  { value: "12:00", label: "12:00 PM" },
  { value: "18:00", label: "6:00 PM" },
  { value: "20:00", label: "8:00 PM" },
  { value: "21:30", label: "9:30 PM" },
] as const;

const TIMEZONE_OPTIONS = [
  { value: "Asia/Kolkata", label: "India · IST (UTC+05:30)", short: "IST" },
  { value: "UTC", label: "UTC (Coordinated)", short: "UTC" },
  { value: "Asia/Dubai", label: "Dubai · GST (UTC+04:00)", short: "GST" },
  { value: "Asia/Singapore", label: "Singapore · SGT (UTC+08:00)", short: "SGT" },
  { value: "Europe/London", label: "London · UK", short: "UK" },
  { value: "America/New_York", label: "New York · US ET", short: "ET" },
] as const;

function formatDailyTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  if (!Number.isFinite(h) || !mStr) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

function getTimezoneShortLabel(tz: string): string {
  return TIMEZONE_OPTIONS.find((t) => t.value === tz)?.short || tz;
}

interface AutomationConfigState {
  isEnabled: boolean;
  scheduleMode: "interval" | "daily_times";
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
  liveStage: string;
  liveProgress: number;
  liveMessage: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunSummary: string;
}

const DEFAULT_CONFIG: AutomationConfigState = {
  isEnabled: false,
  scheduleMode: "interval",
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
};

function formatCountdown(nextRunAt: string | null, nowMs: number): string {
  if (!nextRunAt) return "";
  const diffSec = Math.max(
    0,
    Math.floor((new Date(nextRunAt).getTime() - nowMs) / 1000)
  );
  if (diffSec === 0) return "Running shortly...";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export default function AgentPage() {
  const { toast } = useToast();
  const { confirmDelete } = useConfirmDelete();
  const { refreshCollections } = useCollections();
  const [activeTab, setActiveTab] = useState<AgentTab>("autopilot");
  const [sources, setSources] = useState<TrackedSourceDTO[]>([]);
  const [posts, setPosts] = useState<AnalyzedSourcePostDTO[]>([]);
  const [logs, setLogs] = useState<AgentRunLogDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningAll, setRunningAll] = useState(false);
  const [runningSourceId, setRunningSourceId] = useState<string | null>(null);
  const [rewritingId, setRewritingId] = useState<string | null>(null);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);

  const [config, setConfig] = useState<AutomationConfigState>(DEFAULT_CONFIG);
  const [latestVaultPost, setLatestVaultPost] = useState<GeneratedPostDTO | null>(
    null
  );
  const [customMinutesInput, setCustomMinutesInput] = useState("");
  const [customTimeInput, setCustomTimeInput] = useState("08:00");
  const [saveBadge, setSaveBadge] = useState<"idle" | "saving" | "saved">("idle");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadAll = useCallback(
    async (_triggerReel?: boolean) => {
      void _triggerReel;
      try {
        const [sRes, pRes, lRes, cRes, vRes] = await Promise.all([
          apiFetch("/api/agent/sources"),
          apiFetch("/api/agent/posts"),
          apiFetch("/api/agent/logs"),
          apiFetch("/api/agent/config"),
          apiFetch("/api/vault?limit=1"),
        ]);
        const [sData, pData, lData, cData, vData] = await Promise.all([
          sRes.json(),
          pRes.json(),
          lRes.json(),
          cRes.json(),
          vRes.json(),
        ]);
        if (Array.isArray(sData.sources)) setSources(sData.sources);
        if (Array.isArray(pData.posts)) setPosts(pData.posts);
        if (Array.isArray(lData.logs)) setLogs(lData.logs);
        if (Array.isArray(vData.posts) && vData.posts[0]) {
          setLatestVaultPost(vData.posts[0] as GeneratedPostDTO);
        }
        if (cData?.config) {
          setConfig({ ...DEFAULT_CONFIG, ...cData.config });
          if (
            cData.config.intervalMinutes > 0 &&
            !INTERVAL_PRESETS.some((p) => p.minutes === cData.config.intervalMinutes)
          ) {
            setCustomMinutesInput(String(cData.config.intervalMinutes));
          }
        }
      } catch {
        toast({ title: "Failed to load Automation Hub data", kind: "error" });
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const lastStageRef = useRef<string>("idle");
  const [dismissedPipelineBanner, setDismissedPipelineBanner] = useState(false);

  // Live 1-second countdown ticker + fast 1.5s progress + log polling while running (or 15s idle sync)
  useEffect(() => {
    const isActivelyRunning = runningAll || Boolean(runningSourceId) || config.isRunning;
    const secTimer = setInterval(() => setNowMs(Date.now()), 1000);
    const pollMs = isActivelyRunning ? 1500 : 15_000;
    const prevRunningRef = { active: isActivelyRunning };

    const pollTimer = setInterval(async () => {
      try {
        const requests: [Promise<Response>, Promise<Response> | null] = [
          apiFetch("/api/agent/config", { cache: "no-store" }),
          isActivelyRunning ? apiFetch("/api/agent/logs", { cache: "no-store" }) : null,
        ];
        const res = await requests[0];
        const data = await res.json();
        if (requests[1]) {
          try {
            const logRes = await requests[1];
            const logData = await logRes.json();
            if (Array.isArray(logData?.logs)) {
              setLogs(logData.logs);
            }
          } catch {
            // ignore transient log poll errors
          }
        }
        if (data?.config) {
          if (
            data.config.liveStage &&
            data.config.liveStage !== "failed" &&
            data.config.liveStage !== "partial_error" &&
            data.config.liveStage !== "completed" &&
            data.config.liveStage !== "idle"
          ) {
            lastStageRef.current = data.config.liveStage;
            setDismissedPipelineBanner(false);
          }
          setConfig({ ...DEFAULT_CONFIG, ...data.config });
          if (data.triggeredDueRun || (prevRunningRef.active && !data.config.isRunning)) {
            await loadAll(Boolean(data.config.autoGenerateReels ?? true));
          }
          prevRunningRef.active = Boolean(data.config.isRunning);
        }
      } catch {
        // ignore transient poll errors
      }
    }, pollMs);

    return () => {
      clearInterval(secTimer);
      clearInterval(pollTimer);
    };
  }, [config.isRunning, loadAll, runningAll, runningSourceId]);

  const updateAndAutoSaveConfig = useCallback(
    async (
      patch: Partial<
        Pick<
          AutomationConfigState,
          | "isEnabled"
          | "scheduleMode"
          | "intervalMinutes"
          | "dailyTimes"
          | "timezone"
          | "targetLanguage"
          | "targetTone"
          | "highInteractionMode"
          | "forceAutoPublish"
          | "publishPlatforms"
          | "autoGenerateReels"
          | "maxPostsPerRun"
        >
      >
    ) => {
      setConfig((prev) => {
        const nextMode = patch.scheduleMode ?? prev.scheduleMode;
        const nextInterval = patch.intervalMinutes ?? prev.intervalMinutes;
        const nextDailyTimes = patch.dailyTimes ?? prev.dailyTimes;
        const nextEnabled =
          typeof patch.isEnabled === "boolean"
            ? patch.isEnabled
            : nextMode === "daily_times"
              ? nextDailyTimes.length > 0
              : typeof patch.intervalMinutes === "number"
                ? nextInterval > 0
                : prev.isEnabled;
        return {
          ...prev,
          ...patch,
          scheduleMode: nextMode,
          intervalMinutes: nextInterval,
          dailyTimes: nextDailyTimes,
          isEnabled: nextEnabled,
        };
      });
      setSaveBadge("saving");

      try {
        const res = await apiFetch("/api/agent/config", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Auto-save failed");

        if (data.config) {
          setConfig({ ...DEFAULT_CONFIG, ...data.config });
        }
        setSaveBadge("saved");
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => setSaveBadge("idle"), 2500);

        if (Array.isArray(patch.dailyTimes)) {
          const tzLabel = getTimezoneShortLabel(
            patch.timezone || config.timezone || "Asia/Kolkata"
          );
          toast({
            title:
              patch.dailyTimes.length > 0
                ? `Daily schedule saved (${patch.dailyTimes.map(formatDailyTime12h).join(", ")} ${tzLabel})`
                : "Daily schedule cleared",
            description:
              patch.dailyTimes.length > 0
                ? "Auto-Pilot will post automatically at these exact times every day."
                : undefined,
            kind: "success",
          });
        } else if (typeof patch.intervalMinutes === "number") {
          toast({
            title:
              patch.intervalMinutes > 0
                ? `Auto-Schedule saved (every ${patch.intervalMinutes} min)`
                : "Auto-Schedule turned off",
            description:
              patch.intervalMinutes > 0
                ? "Your saved settings will run automatically with zero manual interaction."
                : undefined,
            kind: "success",
          });
        }
      } catch (err) {
        setSaveBadge("idle");
        toast({
          title: "Could not save setting",
          description: err instanceof Error ? err.message : "Error",
          kind: "error",
        });
      }
    },
    [config.timezone, toast]
  );

  const hasSavedSchedule =
    config.scheduleMode === "daily_times"
      ? config.dailyTimes.length > 0
      : config.intervalMinutes > 0;
  const tzShort = getTimezoneShortLabel(config.timezone || "Asia/Kolkata");
  const scheduleSummaryText =
    config.scheduleMode === "daily_times" && config.dailyTimes.length > 0
      ? `Daily at ${config.dailyTimes.map(formatDailyTime12h).join(", ")} (${tzShort})`
      : `Every ${config.intervalMinutes} min`;

  const handleControlAction = useCallback(
    async (action: "pause" | "resume" | "stop") => {
      try {
        const res = await apiFetch("/api/agent/config", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Action failed");
        if (data.config) setConfig({ ...DEFAULT_CONFIG, ...data.config });
        if (action === "stop") setRunningAll(false);

        toast({
          title:
            action === "stop"
              ? "Automation Stopped"
              : action === "pause"
                ? "Auto-Pilot Paused"
                : "Auto-Pilot Resumed",
          description:
            action === "stop"
              ? "Active run halted and auto-schedule stopped."
              : action === "pause"
                ? `Schedule paused (saved ${config.intervalMinutes} min timer preserved).`
                : `Running automatically every ${data.config?.intervalMinutes ?? config.intervalMinutes} min.`,
          kind: action === "resume" ? "success" : "info",
        });
      } catch (err) {
        toast({
          title: "Action failed",
          description: err instanceof Error ? err.message : "Error",
          kind: "error",
        });
      }
    },
    [config.intervalMinutes, toast]
  );

  const handleRunAgent = useCallback(
    async (sourceId?: string) => {
      if (sourceId) setRunningSourceId(sourceId);
      else setRunningAll(true);
      setDismissedPipelineBanner(false);
      lastStageRef.current = "fetching";
      setConfig((prev) => ({
        ...prev,
        isRunning: true,
        liveStage: "fetching",
        liveProgress: 5,
        liveMessage: "Initializing automation run...",
      }));

      try {
        const res = await apiFetch("/api/agent/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(sourceId ? { sourceId } : {}),
            highInteractionMode: config.highInteractionMode,
            maxPostsPerRun: config.maxPostsPerRun,
            forceAutoPublish: config.forceAutoPublish,
            publishPlatforms: config.publishPlatforms,
            autoGenerateReels: config.autoGenerateReels,
            targetLanguage: config.targetLanguage,
            targetTone: config.targetTone,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Agent run failed");

        const runStatus = data.runLog?.status;
        if (runStatus === "failed" || runStatus === "partial_error") {
          const lastErr = [...(data.runLog?.logs || [])]
            .reverse()
            .find((l: { level: string }) => l.level === "error")?.message;
          toast({
            title:
              runStatus === "failed"
                ? "Source fetch blocked / failed"
                : "Completed with source warnings",
            description:
              lastErr ||
              `New: ${data.runLog?.newPostsFound ?? 0} · Rewritten: ${data.runLog?.postsGenerated ?? 0}`,
            kind: "error",
          });
        } else {
          toast({
            title: `Automation finished (${config.targetLanguage})`,
            description: `New: ${data.runLog?.newPostsFound ?? 0} · Rewritten & Polished: ${data.runLog?.postsGenerated ?? 0} · Auto-Posted: ${data.runLog?.postsAutoPublished ?? 0}`,
            kind: "success",
          });
        }
        await loadAll(
          Boolean(
            config.autoGenerateReels && (data.runLog?.postsGenerated ?? 0) > 0
          )
        );
      } catch (err) {
        toast({
          title: "Automation run failed",
          description: err instanceof Error ? err.message : "Error",
          kind: "error",
        });
      } finally {
        setRunningAll(false);
        setRunningSourceId(null);
      }
    },
    [
      config.autoGenerateReels,
      config.forceAutoPublish,
      config.highInteractionMode,
      config.maxPostsPerRun,
      config.publishPlatforms,
      config.targetLanguage,
      config.targetTone,
      loadAll,
      toast,
    ]
  );

  const handleCreateSource = async (payload: {
    name: string;
    platform: WatchlistPlatform;
    profileUrl: string;
    handle?: string;
    category?: string;
    autoRewrite: boolean;
    autoPublish: boolean;
    publishPlatforms?: PublishTargetPlatform[];
    minWorthinessScore: number;
    checkIntervalHours: number;
  }) => {
    const res = await apiFetch("/api/agent/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: "Error adding source", description: data.error, kind: "error" });
      throw new Error(data.error);
    }
    toast({ title: "Source added to Automation", kind: "success" });
    await loadAll();
  };

  const handleBulkCreateSources = async (payload: {
    bulkUrls: string[];
    category?: string;
    autoRewrite: boolean;
    autoPublish: boolean;
    publishPlatforms?: PublishTargetPlatform[];
    minWorthinessScore: number;
  }) => {
    const res = await apiFetch("/api/agent/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: "Error adding sources", description: data.error, kind: "error" });
      throw new Error(data.error);
    }
    toast({
      title: `Added ${data.sources?.length ?? 0} source(s) to Watchlist`,
      kind: "success",
    });
    await loadAll();
  };

  const handleUpdateSource = async (
    id: string,
    patch: Partial<TrackedSourceDTO>
  ) => {
    const res = await apiFetch(`/api/agent/sources/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: "Update failed", description: data.error, kind: "error" });
      return;
    }
    setSources((prev) => prev.map((s) => (s._id === id ? data.source : s)));
  };

  const handleDeleteSource = async (id: string) => {
    const src = sources.find((s) => s._id === id);
    confirmDelete({
      title: "Delete Watchlist Source?",
      description:
        "This permanently removes the watchlist source and cascades deletion to all its analyzed feed posts and generated rewrites in MongoDB.",
      itemLabel: src ? `${src.name} (@${src.handle})` : "Watchlist source",
      details: [
        "Deletes TrackedSource from MongoDB",
        "Deletes all AnalyzedSourcePosts scraped from this source",
        "Deletes linked GeneratedPosts & unreferenced generated media",
      ],
      confirmLabel: "Delete Source & Content",
      onConfirm: async () => {
        const res = await apiFetch(`/api/agent/sources/${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast({ title: "Delete failed", description: data.error, kind: "error" });
          throw new Error(data.error || "Delete failed");
        }
        setSources((prev) => prev.filter((s) => s._id !== id));
        void loadAll();
        void refreshCollections();
        toast({
          title: "Source & linked posts deleted from DB",
          description: `Removed ${data.deletedAnalyzedCount ?? 0} analyzed & ${data.deletedGeneratedCount ?? 0} generated post(s).`,
          kind: "info",
        });
      },
    });
  };

  const handlePasteTest = async (pastedPost: {
    sourceName: string;
    platform: WatchlistPlatform;
    text: string;
    originalUrl?: string;
  }) => {
    const res = await apiFetch("/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pastedPost,
        highInteractionMode: config.highInteractionMode,
        forceAutoPublish: config.forceAutoPublish,
        publishPlatforms: config.publishPlatforms,
        autoGenerateReels: config.autoGenerateReels,
        targetLanguage: config.targetLanguage,
        targetTone: config.targetTone,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: "Paste test failed", description: data.error, kind: "error" });
      throw new Error(data.error);
    }
    toast({
      title: `Pasted post rewritten (${config.targetLanguage})`,
      description: `Generated: ${data.runLog?.postsGenerated ?? 0} · Auto-Posted FB: ${data.runLog?.postsAutoPublished ?? 0}`,
      kind: "success",
    });
    await loadAll(Boolean(config.autoGenerateReels));
  };

  const handleRewritePost = async (analyzedId: string) => {
    setRewritingId(analyzedId);
    try {
      const res = await apiFetch(`/api/agent/posts/${analyzedId}/rewrite`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Rewrite failed");

      toast({
        title: "Original post & visual created",
        description: "Queued in Content Vault as Ready.",
        kind: "success",
      });
      await loadAll(Boolean(config.autoGenerateReels));
    } catch (err) {
      toast({
        title: "Rewrite failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setRewritingId(null);
    }
  };

  const handleDeleteAnalyzedPost = async (id: string) => {
    const target = posts.find((p) => p._id === id);
    confirmDelete({
      title: "Delete Analyzed Post?",
      description:
        "This permanently deletes the analyzed feed item and any generated rewrite/media created from it.",
      itemLabel: target?.originalText?.slice(0, 120) || "Analyzed post",
      details: [
        "Deletes AnalyzedSourcePost from MongoDB",
        "Deletes linked GeneratedPost rewrite & unreferenced media",
      ],
      confirmLabel: "Delete Permanently",
      onConfirm: async () => {
        const res = await apiFetch(`/api/agent/posts?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast({
            title: "Delete failed",
            description: data.error || "Could not delete analyzed post.",
            kind: "error",
          });
          throw new Error(data.error || "Delete failed");
        }
        setPosts((prev) => prev.filter((p) => p._id !== id));
        void loadAll();
        void refreshCollections();
        toast({
          title: "Analyzed post & linked rewrite deleted from DB",
          kind: "info",
        });
      },
    });
  };

  const handleClearDemoPosts = async () => {
    confirmDelete({
      title: "Clear All Sample Demo Posts?",
      description:
        "Removes all sample demo feed posts and any linked rewritten posts/media from MongoDB.",
      details: [
        "Deletes all demo-* AnalyzedSourcePosts in this collection",
        "Deletes linked GeneratedPosts & unreferenced generated media",
      ],
      confirmLabel: "Clear Sample Posts",
      onConfirm: async () => {
        const res = await apiFetch("/api/agent/posts?demoOnly=true", {
          method: "DELETE",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast({
            title: "Clear failed",
            description: data.error || "Could not clear sample posts.",
            kind: "error",
          });
          throw new Error(data.error || "Clear failed");
        }
        setPosts((prev) =>
          prev.filter((p) => !p.externalPostId?.startsWith("demo-"))
        );
        void loadAll();
        void refreshCollections();
        toast({
          title: `Cleared ${data.deletedCount ?? 0} sample post(s) from DB`,
          kind: "success",
        });
      },
    });
  };

  const handleDeleteLog = async (id: string) => {
    const target = logs.find((l) => l._id === id);
    confirmDelete({
      title: "Delete Agent Run Log?",
      description: "Permanently deletes this sweep execution log from MongoDB.",
      itemLabel: target
        ? `${target.triggerType.toUpperCase()} run · ${new Date(target.startedAt).toLocaleString()}`
        : "Agent run log",
      confirmLabel: "Delete Log",
      onConfirm: async () => {
        const res = await apiFetch(`/api/agent/logs?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          toast({ title: "Could not delete run log", kind: "error" });
          throw new Error("Could not delete run log");
        }
        setLogs((prev) => prev.filter((l) => l._id !== id));
        toast({ title: "Run log deleted from DB", kind: "info" });
      },
    });
  };

  const handleClearLogs = async () => {
    confirmDelete({
      title: "Clear All Run Logs?",
      description:
        "Permanently deletes every agent run history log for the active account collection from MongoDB.",
      details: [`Deletes ${logs.length} run log record(s) from MongoDB`],
      confirmLabel: "Clear All Logs",
      onConfirm: async () => {
        const res = await apiFetch("/api/agent/logs", { method: "DELETE" });
        if (!res.ok) {
          toast({ title: "Could not clear run logs", kind: "error" });
          throw new Error("Could not clear run logs");
        }
        setLogs([]);
        toast({ title: "All run logs cleared from DB", kind: "info" });
      },
    });
  };

  const activeSourcesCount = sources.filter((s) => s.isActive).length;
  const rewrittenCount = posts.filter((p) => p.pipelineStatus === "rewritten").length;
  const totalAutoPublished = logs.reduce(
    (sum, r) => sum + (r.postsAutoPublished || 0),
    0
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
              <Bot className="h-5 w-5 shrink-0 text-indigo-400" />
              Automation Command Center
            </h1>
            <ActiveCollectionBadge />
            {saveBadge !== "idle" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                {saveBadge === "saving" ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Check className="h-3 w-3" /> Auto-saved
                  </>
                )}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Settings auto-save to MongoDB and run automatically on your chosen schedule with zero interaction.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPasteModalOpen(true)}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-indigo-500/40 sm:flex-initial"
          >
            <ClipboardPaste className="h-4 w-4 text-indigo-400" />
            Test Paste Post
          </button>

          <Link
            href="/analytics"
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-indigo-500/40"
          >
            <BarChart3 className="h-4 w-4 text-emerald-400" />
            <span className="hidden sm:inline">View Graphs</span>
          </Link>

          <button
            type="button"
            disabled={runningAll || config.isRunning}
            onClick={() => handleRunAgent()}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50 sm:flex-initial"
          >
            {runningAll || config.isRunning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {runningAll || config.isRunning ? "Running..." : "Run Now"}
          </button>

          {hasSavedSchedule ? (
            <button
              type="button"
              onClick={() =>
                handleControlAction(config.isEnabled ? "pause" : "resume")
              }
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition ${
                config.isEnabled
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-400 hover:bg-amber-500/25"
                  : "border-emerald-500/40 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
              }`}
            >
              {config.isEnabled ? (
                <>
                  <Pause className="h-4 w-4" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  Resume
                </>
              )}
            </button>
          ) : null}

          {runningAll || config.isRunning || config.isEnabled ? (
            <button
              type="button"
              onClick={() => handleControlAction("stop")}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/25"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop
            </button>
          ) : null}
        </div>
      </div>

      {/* Live Auto-Pilot Status Banner (Active or Paused) */}
      {config.isEnabled && hasSavedSchedule ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
            <div>
              <span className="font-semibold text-emerald-300">
                Auto-Pilot Running {scheduleSummaryText}
              </span>
              <span className="ml-2 text-emerald-200/80">
                · Language: {config.targetLanguage} ·{" "}
                {config.forceAutoPublish
                  ? `Auto-Post: ${config.publishPlatforms.map((p) => p.toUpperCase()).join(" + ")}`
                  : "Vault Queue"}
              </span>
              {config.lastRunSummary ? (
                <p className="mt-0.5 text-[11px] text-emerald-200/75">
                  Last run: {config.lastRunSummary}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl bg-black/25 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-300">
              {config.isRunning
                ? "Executing now..."
                : `Next run in ${formatCountdown(config.nextRunAt, nowMs)}`}
            </span>
            <button
              type="button"
              onClick={() => handleControlAction("pause")}
              className="flex min-h-[36px] items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              <Pause className="h-3.5 w-3.5" />
              Pause
            </button>
            <button
              type="button"
              onClick={() => handleControlAction("stop")}
              className="flex min-h-[36px] items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          </div>
        </div>
      ) : !config.isEnabled && hasSavedSchedule ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <Pause className="h-4 w-4 text-amber-400" />
            <div>
              <span className="font-semibold text-amber-300">
                Auto-Pilot Paused
              </span>
              <span className="ml-2 text-amber-200/80">
                · Saved schedule: {scheduleSummaryText} · {config.targetLanguage}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleControlAction("resume")}
              className="flex min-h-[36px] items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5" />
              Resume
            </button>
            <button
              type="button"
              onClick={() =>
                updateAndAutoSaveConfig(
                  config.scheduleMode === "daily_times"
                    ? { dailyTimes: [], isEnabled: false }
                    : { intervalMinutes: 0, isEnabled: false }
                )
              }
              className="flex min-h-[36px] items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
            >
              <Square className="h-3 w-3 fill-current" />
              Clear Schedule
            </button>
          </div>
        </div>
      ) : null}

      {/* Interactive n8n Automation Pipeline Card (Manual or Scheduled Runs + Errors) */}
      {(runningAll ||
        Boolean(runningSourceId) ||
        config.isRunning ||
        config.liveStage === "completed" ||
        config.liveStage === "partial_error" ||
        config.liveStage === "failed") &&
      !dismissedPipelineBanner
        ? (() => {
            const isActivelyRunning = runningAll || Boolean(runningSourceId) || config.isRunning;
            const latestRun = logs[0];
            const belongsToNewRunStart = isActivelyRunning && latestRun?.status !== "running";
            const visibleRunLogs = belongsToNewRunStart ? [] : latestRun?.logs || [];
            const activeStage =
              isActivelyRunning &&
              (config.liveStage === "idle" ||
                config.liveStage === "completed" ||
                config.liveStage === "failed" ||
                config.liveStage === "partial_error")
                ? "fetching"
                : config.liveStage;

            const latestErrFromLogs =
              !belongsToNewRunStart &&
              (isActivelyRunning ||
                latestRun?.status === "failed" ||
                latestRun?.status === "partial_error" ||
                config.liveStage === "failed" ||
                config.liveStage === "partial_error")
                ? [...visibleRunLogs].reverse().find((l) => l.level === "error")?.message
                : undefined;

            const latestWarnFromLogs =
              !belongsToNewRunStart && !latestErrFromLogs
                ? [...visibleRunLogs].reverse().find((l) => l.level === "warn")?.message
                : undefined;

            const mapped = buildAutomationWorkflowNodes({
              liveStage: activeStage,
              liveProgress: config.liveProgress,
              liveMessage: config.liveMessage,
              isRunning: isActivelyRunning,
              lastActiveStage: lastStageRef.current,
              errorMessage: latestErrFromLogs,
              warningMessage: latestWarnFromLogs,
              latestRunStatus: belongsToNewRunStart ? "running" : latestRun?.status,
              autoGenerateReels: config.autoGenerateReels,
            });
            return (
              <WorkflowPipeline
                title="Auto-Pilot Execution Workflow"
                badgeLabel={config.targetLanguage}
                progressPct={mapped.progressPct}
                statusLabel={
                  mapped.hasError && mapped.resolvedError
                    ? mapped.resolvedError
                    : config.liveMessage ||
                      (isActivelyRunning
                        ? "Running automation pipeline..."
                        : "Pipeline finished")
                }
                nodes={mapped.nodes}
                isRunning={isActivelyRunning}
                hasError={mapped.hasError}
                hasPartialError={mapped.hasPartialError}
                errorMessage={mapped.resolvedError}
                liveLogs={visibleRunLogs}
                onRetry={() => {
                  setDismissedPipelineBanner(false);
                  void handleRunAgent();
                }}
                onDismiss={() => setDismissedPipelineBanner(true)}
              />
            );
          })()
        : null}

      {/* Top-of-Dashboard Unified FFmpeg 9:16 MP4 Reel Preview & Controls */}
      {!loading && latestVaultPost ? (
        <AgentReelAssembler
          latestPost={latestVaultPost}
          onPostUpdated={(updated) => setLatestVaultPost(updated)}
          onNotify={toast}
        />
      ) : null}

      {/* Clean Tab Navigation */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 sm:grid-cols-4">
        {(
          [
            { id: "autopilot", label: "1. Auto-Pilot", icon: Sparkles },
            { id: "sources", label: `2. Sources (${sources.length})`, icon: Layers },
            { id: "feed", label: `3. Fetched (${posts.length})`, icon: Flame },
            { id: "logs", label: `4. Run Logs (${logs.length})`, icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition ${
                active
                  ? "bg-indigo-500/15 text-indigo-500 ring-1 ring-indigo-500/30 dark:text-indigo-300"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--bg-surface)]" />
          <div className="h-56 animate-pulse rounded-2xl bg-[var(--bg-surface)]" />
        </div>
      ) : (
        <>
          {activeTab === "autopilot" ? (
            <div className="space-y-4">
              {/* Visual 5-Step Flow Strip */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-indigo-400">
                  End-to-End Automated Pipeline
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                  {[
                    { step: "1. Fetch", desc: `${activeSourcesCount} active source(s)` },
                    { step: "2. Filter", desc: "Removes ads & low value" },
                    { step: "3. Rewrite", desc: `${config.targetLanguage} scroll-stop hook` },
                    { step: "4. Visual", desc: "Custom feed image" },
                    {
                      step: "5. Publish",
                      desc: config.forceAutoPublish
                        ? config.publishPlatforms.map((p) => p.toUpperCase()).join(" + ")
                        : "Saves in Vault",
                    },
                  ].map((node, i) => (
                    <div
                      key={node.step}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-primary)]">
                          {node.step}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-muted)]">
                          {node.desc}
                        </p>
                      </div>
                      {i < 4 ? (
                        <ArrowRight className="hidden h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] sm:block" />
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* Language & Tone + Persistent Auto-Save Schedule Cards */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-7">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-sm font-semibold sm:text-base">
                      <Languages className="h-4 w-4 text-indigo-400" />
                      Rewrite Language &amp; Facebook Algo Style
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Every change saves automatically and applies to every scheduled run.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      Output Language for Rewritten Posts
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {LANGUAGES.map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() =>
                            updateAndAutoSaveConfig({ targetLanguage: lang })
                          }
                          className={`min-h-[46px] rounded-xl border text-xs font-semibold transition sm:text-sm ${
                            config.targetLanguage === lang
                              ? "border-indigo-500 bg-indigo-500/15 text-indigo-500 dark:text-indigo-300"
                              : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 text-[var(--text-secondary)]"
                          }`}
                        >
                          {lang}
                          {lang === "Hindi" ? " (हिंदी)" : ""}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        Voice &amp; Tone
                      </label>
                      <select
                        value={config.targetTone}
                        onChange={(e) =>
                          updateAndAutoSaveConfig({ targetTone: e.target.value })
                        }
                        className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium outline-none"
                      >
                        {AUTOMATION_TONES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        Top Picks per Source
                      </label>
                      <select
                        value={config.maxPostsPerRun}
                        onChange={(e) =>
                          updateAndAutoSaveConfig({
                            maxPostsPerRun: Number(e.target.value),
                          })
                        }
                        className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium outline-none"
                      >
                        <option value={1}>Top 1 Highest-Interaction</option>
                        <option value={2}>Top 2 Highest-Interaction</option>
                        <option value={3}>Top 3 Highest-Interaction</option>
                        <option value={5}>Top 5 Highest-Interaction</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Persistent Auto-Post & Timing Card */}
                <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-5">
                  <h2 className="font-display text-sm font-semibold sm:text-base">
                    Auto-Schedule &amp; Multi-Platform Posting
                  </h2>

                  <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3 text-xs">
                    <input
                      type="checkbox"
                      checked={config.highInteractionMode}
                      onChange={(e) =>
                        updateAndAutoSaveConfig({
                          highInteractionMode: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <div>
                      <div className="flex items-center gap-1 font-semibold">
                        <Flame className="h-3.5 w-3.5 text-amber-500" />
                        2-Pass Perfection Polish
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Sharpens hook under 125 chars &amp; comment trigger
                      </p>
                    </div>
                  </label>

                  <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3 text-xs">
                    <input
                      type="checkbox"
                      checked={config.forceAutoPublish}
                      onChange={(e) =>
                        updateAndAutoSaveConfig({
                          forceAutoPublish: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <div>
                      <div className="flex items-center gap-1 font-semibold">
                        <Zap className="h-3.5 w-3.5 text-emerald-400" />
                        Auto-Post Directly to Selected Platforms
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {totalAutoPublished} published automatically so far
                      </p>
                    </div>
                  </label>

                  {config.forceAutoPublish ? (
                    <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 text-xs">
                      <span className="block font-semibold text-[var(--text-secondary)]">
                        Auto-Publish Targets (Facebook · Instagram · YouTube Shorts)
                      </span>
                      <PlatformPublishSelector
                        selected={config.publishPlatforms}
                        onChange={(next) =>
                          updateAndAutoSaveConfig({ publishPlatforms: next })
                        }
                        compact
                      />
                    </div>
                  ) : null}

                  <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border border-indigo-500/25 bg-indigo-500/8 p-3 text-xs">
                    <input
                      type="checkbox"
                      checked={Boolean(config.autoGenerateReels)}
                      onChange={(e) =>
                        updateAndAutoSaveConfig({
                          autoGenerateReels: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <div>
                      <div className="flex items-center gap-1 font-semibold">
                        <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                        Auto 9:16 Reels (5 Distinct Cloudflare Images + Audio)
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Builds 5 distinct 9:16 scenes &amp; stitches with synced audio + captions
                      </p>
                    </div>
                  </label>

                  {/* Persistent Schedule Mode: Interval OR Daily Fixed Times (IST) */}
                  <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3 text-xs">
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateAndAutoSaveConfig({ scheduleMode: "interval" })
                        }
                        className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold transition ${
                          config.scheduleMode === "interval"
                            ? "bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Timer className="h-3.5 w-3.5" />
                        Repeat Interval
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const defaultTimes =
                            config.dailyTimes.length > 0
                              ? config.dailyTimes
                              : ["08:00"];
                          updateAndAutoSaveConfig({
                            scheduleMode: "daily_times",
                            dailyTimes: defaultTimes,
                            timezone: config.timezone || "Asia/Kolkata",
                          });
                        }}
                        className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold transition ${
                          config.scheduleMode === "daily_times"
                            ? "bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        Daily Times (IST)
                      </button>
                    </div>

                    {config.scheduleMode === "daily_times" ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            Post Every Day At ({tzShort})
                          </span>
                          <select
                            value={config.timezone || "Asia/Kolkata"}
                            onChange={(e) =>
                              updateAndAutoSaveConfig({
                                scheduleMode: "daily_times",
                                timezone: e.target.value,
                              })
                            }
                            aria-label="Schedule timezone"
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-semibold outline-none"
                          >
                            {TIMEZONE_OPTIONS.map((tz) => (
                              <option key={tz.value} value={tz.value}>
                                {tz.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Quick 1-click daily presets */}
                        <div className="flex flex-wrap gap-1.5">
                          {DAILY_TIME_PRESETS.map((preset) => {
                            const active = config.dailyTimes.includes(preset.value);
                            return (
                              <button
                                key={preset.value}
                                type="button"
                                onClick={() => {
                                  const next = active
                                    ? config.dailyTimes.filter(
                                        (t) => t !== preset.value
                                      )
                                    : [...config.dailyTimes, preset.value].sort();
                                  updateAndAutoSaveConfig({
                                    scheduleMode: "daily_times",
                                    dailyTimes: next,
                                    isEnabled: next.length > 0,
                                  });
                                }}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                  active
                                    ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-400"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-indigo-500/35"
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>

                        {/* Custom Time Picker + Add */}
                        <div className="flex items-center gap-2">
                          <input
                            type="time"
                            value={customTimeInput}
                            onChange={(e) => setCustomTimeInput(e.target.value)}
                            aria-label="Pick custom daily post time"
                            className="min-h-[38px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold outline-none focus:border-indigo-500"
                          />
                          <button
                            type="button"
                            disabled={!customTimeInput}
                            onClick={() => {
                              if (!customTimeInput) return;
                              const next = Array.from(
                                new Set([...config.dailyTimes, customTimeInput])
                              ).sort();
                              updateAndAutoSaveConfig({
                                scheduleMode: "daily_times",
                                dailyTimes: next,
                                isEnabled: true,
                              });
                            }}
                            className="flex min-h-[38px] items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Time
                          </button>
                        </div>

                        {/* Selected Daily Time Chips */}
                        {config.dailyTimes.length > 0 ? (
                          <div className="space-y-1.5 pt-0.5">
                            <div className="flex flex-wrap gap-1.5">
                              {config.dailyTimes.map((t) => (
                                <span
                                  key={t}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-400"
                                >
                                  <Clock className="h-3 w-3" />
                                  {formatDailyTime12h(t)} {tzShort}
                                  <button
                                    type="button"
                                    aria-label={`Remove ${t}`}
                                    onClick={() => {
                                      const next = config.dailyTimes.filter(
                                        (x) => x !== t
                                      );
                                      updateAndAutoSaveConfig({
                                        scheduleMode: "daily_times",
                                        dailyTimes: next,
                                        isEnabled: next.length > 0,
                                      });
                                    }}
                                    className="rounded-full p-0.5 hover:bg-emerald-500/20"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                            {config.nextRunAt ? (
                              <p className="text-[11px] text-[var(--text-muted)]">
                                Next scheduled run:{" "}
                                <strong className="text-[var(--text-primary)]">
                                  {new Intl.DateTimeFormat("en-IN", {
                                    timeZone: config.timezone || "Asia/Kolkata",
                                    dateStyle: "medium",
                                    timeStyle: "short",
                                  }).format(new Date(config.nextRunAt))}{" "}
                                  ({tzShort})
                                </strong>
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <p className="text-[11px] text-amber-400">
                            Pick at least one daily time (e.g. 8:00 AM IST) to enable daily auto-posting.
                          </p>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-semibold">
                            <Timer className="h-3.5 w-3.5 text-indigo-400" />
                            Run Automatically Every
                          </span>
                          <select
                            value={
                              INTERVAL_PRESETS.some(
                                (p) => p.minutes === config.intervalMinutes
                              )
                                ? config.intervalMinutes
                                : "custom"
                            }
                            onChange={(e) => {
                              if (e.target.value === "custom") return;
                              const mins = Number(e.target.value);
                              setCustomMinutesInput("");
                              updateAndAutoSaveConfig({
                                scheduleMode: "interval",
                                intervalMinutes: mins,
                              });
                            }}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold outline-none"
                          >
                            {INTERVAL_PRESETS.map((p) => (
                              <option key={p.minutes} value={p.minutes}>
                                {p.label}
                              </option>
                            ))}
                            {!INTERVAL_PRESETS.some(
                              (p) => p.minutes === config.intervalMinutes
                            ) ? (
                              <option value="custom">
                                Custom ({config.intervalMinutes} min)
                              </option>
                            ) : null}
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            max={10080}
                            value={customMinutesInput}
                            onChange={(e) => setCustomMinutesInput(e.target.value)}
                            placeholder="Custom minutes (e.g. 45)"
                            className="min-h-[38px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs outline-none focus:border-indigo-500"
                          />
                          <button
                            type="button"
                            disabled={!customMinutesInput || Number(customMinutesInput) < 1}
                            onClick={() =>
                              updateAndAutoSaveConfig({
                                scheduleMode: "interval",
                                intervalMinutes: Number(customMinutesInput),
                              })
                            }
                            className="min-h-[38px] rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                          >
                            Set Timer
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick Preview of Active Sources */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {activeSourcesCount} active source account(s)
                  </span>{" "}
                  <span className="text-[var(--text-muted)]">
                    · {rewrittenCount} posts rewritten · {totalAutoPublished} auto-posted to FB
                    {config.lastRunAt
                      ? ` · Last run ${new Date(config.lastRunAt).toLocaleTimeString()}`
                      : ""}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("sources")}
                  className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3.5 text-xs font-semibold text-indigo-400 hover:border-indigo-500/40"
                >
                  Manage Sources →
                </button>
              </div>
            </div>
          ) : null}

          {activeTab === "sources" ? (
            <WatchlistManager
              sources={sources}
              runningSourceId={runningSourceId}
              onCreateSource={handleCreateSource}
              onBulkCreateSources={handleBulkCreateSources}
              onUpdateSource={handleUpdateSource}
              onDeleteSource={handleDeleteSource}
              onRunSource={(id) => handleRunAgent(id)}
            />
          ) : null}

          {activeTab === "feed" ? (
            <AnalyzedPostsTable
              posts={posts}
              rewritingId={rewritingId}
              onRewritePost={handleRewritePost}
              onDeletePost={handleDeleteAnalyzedPost}
              onClearDemoPosts={handleClearDemoPosts}
            />
          ) : null}

          {activeTab === "logs" ? (
            <AgentRunLogs
              logs={logs}
              onDeleteLog={handleDeleteLog}
              onClearLogs={handleClearLogs}
            />
          ) : null}
        </>
      )}

      <PasteTestModal
        open={pasteModalOpen}
        onClose={() => setPasteModalOpen(false)}
        onSubmit={handlePasteTest}
      />
    </div>
  );
}
