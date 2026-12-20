"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bot,
  Check,
  ClipboardPaste,
  Flame,
  History,
  Languages,
  Layers,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Square,
  Timer,
  Zap,
} from "lucide-react";
import { AnalyzedPostsTable } from "@frontend/components/agent/AnalyzedPostsTable";
import { AgentReelAssembler } from "@frontend/components/agent/AgentReelAssembler";
import { AgentRunLogs } from "@frontend/components/agent/AgentRunLogs";
import { PasteTestModal } from "@frontend/components/agent/PasteTestModal";
import { WatchlistManager } from "@frontend/components/agent/WatchlistManager";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useToast } from "@frontend/components/layout/ToastProvider";
import { PlatformPublishSelector } from "@frontend/components/shared/PlatformPublishSelector";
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

interface AutomationConfigState {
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
  liveStage: string;
  liveProgress: number;
  liveMessage: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunSummary: string;
}

const DEFAULT_CONFIG: AutomationConfigState = {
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

  // Live 1-second countdown ticker + fast 1.5s progress polling while running (or 15s idle sync)
  useEffect(() => {
    const secTimer = setInterval(() => setNowMs(Date.now()), 1000);
    const pollMs = runningAll || config.isRunning ? 1500 : 15_000;
    const prevRunningRef = { active: runningAll || config.isRunning };

    const pollTimer = setInterval(async () => {
      try {
        const res = await apiFetch("/api/agent/config", { cache: "no-store" });
        const data = await res.json();
        if (data?.config) {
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
  }, [config.isRunning, loadAll, runningAll]);

  const updateAndAutoSaveConfig = useCallback(
    async (
      patch: Partial<
        Pick<
          AutomationConfigState,
          | "intervalMinutes"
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
      setConfig((prev) => ({
        ...prev,
        ...patch,
        isEnabled:
          typeof patch.intervalMinutes === "number"
            ? patch.intervalMinutes > 0
            : prev.isEnabled,
      }));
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

        if (typeof patch.intervalMinutes === "number") {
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
    [toast]
  );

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
    const res = await apiFetch(`/api/agent/sources/${id}`, { method: "DELETE" });
    if (!res.ok) {
      toast({ title: "Delete failed", kind: "error" });
      return;
    }
    setSources((prev) => prev.filter((s) => s._id !== id));
    toast({ title: "Source removed", kind: "info" });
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
    const res = await apiFetch(`/api/agent/posts?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setPosts((prev) => prev.filter((p) => p._id !== id));
      toast({ title: "Analyzed post deleted", kind: "info" });
    }
  };

  const handleClearDemoPosts = async () => {
    const res = await apiFetch("/api/agent/posts?demoOnly=true", {
      method: "DELETE",
    });
    if (res.ok) {
      const data = await res.json();
      setPosts((prev) =>
        prev.filter((p) => !p.externalPostId?.startsWith("demo-"))
      );
      toast({
        title: `Cleared ${data.deletedCount ?? 0} old sample post(s)`,
        kind: "success",
      });
    }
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

          {config.intervalMinutes > 0 ? (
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
      {config.isEnabled && config.intervalMinutes > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
            <div>
              <span className="font-semibold text-emerald-300">
                Auto-Pilot Running Automatically Every {config.intervalMinutes} min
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
      ) : !config.isEnabled && config.intervalMinutes > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <Pause className="h-4 w-4 text-amber-400" />
            <div>
              <span className="font-semibold text-amber-300">
                Auto-Pilot Paused
              </span>
              <span className="ml-2 text-amber-200/80">
                · Saved timer: Every {config.intervalMinutes} min · {config.targetLanguage}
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
                updateAndAutoSaveConfig({ intervalMinutes: 0 })
              }
              className="flex min-h-[36px] items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
            >
              <Square className="h-3 w-3 fill-current" />
              Clear Timer
            </button>
          </div>
        </div>
      ) : null}

      {/* Real-Time Live Progress Card (Manual or Scheduled Runs) */}
      {runningAll ||
      config.isRunning ||
      config.liveStage === "completed" ||
      config.liveStage === "failed" ? (
        <div className="space-y-3 rounded-2xl border border-indigo-500/30 bg-[var(--bg-surface)] p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {runningAll || config.isRunning ? (
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              ) : (
                <Check
                  className={`h-4 w-4 ${
                    config.liveStage === "failed"
                      ? "text-rose-400"
                      : "text-emerald-400"
                  }`}
                />
              )}
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {config.liveMessage ||
                  (runningAll || config.isRunning
                    ? "Running automation pipeline..."
                    : "Pipeline finished")}
              </span>
            </div>
            <span className="font-mono text-xs font-semibold text-indigo-400">
              {config.liveProgress || (runningAll ? 15 : 100)}%
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                config.liveStage === "failed"
                  ? "bg-rose-500"
                  : config.liveStage === "completed"
                    ? "bg-emerald-500"
                    : "bg-gradient-to-r from-indigo-500 to-violet-500"
              }`}
              style={{ width: `${config.liveProgress || (runningAll ? 15 : 0)}%` }}
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-center text-[10px] font-semibold sm:grid-cols-6 sm:text-[11px]">
            {(
              [
                { id: "fetching", label: "1. Fetch", min: 15 },
                { id: "analyzing", label: "2. Analyze", min: 35 },
                { id: "rewriting", label: "3. Rewrite", min: 58 },
                { id: "imaging", label: "4. 5× CF Images", min: 72 },
                { id: "audio", label: "5. FFmpeg MP4", min: 84 },
                { id: "publishing", label: "6. FB / IG / YT", min: 95 },
              ] as const
            ).map((step) => {
              const prog = config.liveProgress || (runningAll ? 15 : 0);
              const isCurrent = config.liveStage === step.id;
              const isDone =
                config.liveStage === "completed" ||
                (prog > step.min && !isCurrent);
              return (
                <div
                  key={step.id}
                  className={`rounded-lg border px-1.5 py-1.5 transition ${
                    isCurrent
                      ? "border-indigo-500 bg-indigo-500/15 text-indigo-300"
                      : isDone
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 text-[var(--text-muted)]"
                  }`}
                >
                  {step.label}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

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

                  {/* Persistent Schedule Selector + Custom Minutes */}
                  <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3 text-xs">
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
                          updateAndAutoSaveConfig({ intervalMinutes: mins });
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
                            intervalMinutes: Number(customMinutesInput),
                          })
                        }
                        className="min-h-[38px] rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                      >
                        Set Timer
                      </button>
                    </div>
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

          {activeTab === "logs" ? <AgentRunLogs logs={logs} /> : null}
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
