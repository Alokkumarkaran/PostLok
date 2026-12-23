"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Archive,
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Layers,
  Mic2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  UserCheck,
  Zap,
} from "lucide-react";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { WorkflowPipeline } from "@frontend/components/shared/WorkflowPipeline";
import { buildAutomationWorkflowNodes } from "@frontend/lib/workflowMappers";
import { apiFetch } from "@frontend/lib/apiClient";
import type { GeneratedPostDTO } from "@shared/types";

interface DashboardAnalytics {
  summary: {
    totalGenerated: number;
    publishedCount: number;
    scheduledCount: number;
    readyCount: number;
    avgHookScore: number;
    avgHumanScore: number;
    avgDwellSeconds: number;
    totalAnalyzedSources: number;
    noiseBlocked: number;
    agentRunsCount: number;
  };
  recentPerformance: Array<{
    id: string;
    label: string;
    hookPreview: string;
    hookScore: number;
    humanScore: number;
    dwellSeconds: number;
  }>;
}

interface AutomationSnapshot {
  isEnabled: boolean;
  isRunning: boolean;
  autoGenerateReels?: boolean;
  scheduleMode?: "interval" | "daily_times";
  intervalMinutes: number;
  dailyTimes?: string[];
  timezone?: string;
  liveStage: string;
  liveProgress: number;
  liveMessage: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunSummary: string;
}

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

function getInitials(name: string): string {
  const parts = (name || "PL").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name || "PL").slice(0, 2).toUpperCase();
}

export default function DashboardPage() {
  const {
    collections,
    activeCollection,
    switchCollection,
    openCreateModal,
    openEditModal,
  } = useCollections();

  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [recentPosts, setRecentPosts] = useState<GeneratedPostDTO[]>([]);
  const [autoConfig, setAutoConfig] = useState<AutomationSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, vRes, cRes] = await Promise.all([
        apiFetch("/api/analytics", { cache: "no-store" }),
        apiFetch("/api/vault?limit=5", { cache: "no-store" }),
        apiFetch("/api/agent/config", { cache: "no-store" }),
      ]);
      const [aData, vData, cData] = await Promise.all([
        aRes.json().catch(() => null),
        vRes.json().catch(() => null),
        cRes.json().catch(() => null),
      ]);
      if (aData?.summary) setAnalytics(aData as DashboardAnalytics);
      if (Array.isArray(vData?.posts)) setRecentPosts(vData.posts);
      if (cData?.config) setAutoConfig(cData.config as AutomationSnapshot);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const accent = activeCollection?.color || "#6366f1";
  const s = analytics?.summary;

  return (
    <div className="space-y-5">
      {/* Dynamic Active Collection Hero Banner */}
      <div
        className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6"
        style={{
          backgroundImage: `radial-gradient(ellipse 70% 90% at 100% 0%, ${accent}24, transparent 70%)`,
        }}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-lg font-bold text-white shadow-lg"
              style={{ backgroundColor: accent }}
            >
              {getInitials(activeCollection?.name || "PostLok")}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-xl font-bold tracking-tight sm:text-2xl">
                  {activeCollection?.name || "Main Account"}
                </h1>
                {activeCollection?.handle ? (
                  <span className="rounded-lg bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                    {activeCollection.handle}
                  </span>
                ) : null}
                {autoConfig?.isEnabled &&
                ((autoConfig.scheduleMode === "daily_times" &&
                  (autoConfig.dailyTimes?.length ?? 0) > 0) ||
                  autoConfig.intervalMinutes > 0) ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    Auto-Pilot ON
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] sm:text-sm">
                {activeCollection?.description ||
                  "Isolated workspace — all posts, watchlist sources, analytics & publishing are scoped strictly to this collection."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-3 text-xs font-semibold hover:border-indigo-500/40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            {activeCollection ? (
              <button
                type="button"
                onClick={() => openEditModal(activeCollection)}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-3.5 text-xs font-semibold hover:border-indigo-500/40"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit APIs
              </button>
            ) : null}
            <Link
              href="/studio"
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 hover:bg-indigo-500"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Create Post
            </Link>
          </div>
        </div>

        {/* Quick Collection Switch Strip */}
        {collections.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Switch Account:
            </span>
            {collections.map((col) => {
              const selected = col._id === activeCollection?._id;
              return (
                <button
                  key={col._id}
                  type="button"
                  onClick={() => switchCollection(col._id)}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    selected
                      ? "border-indigo-500/50 bg-indigo-500/15 text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 text-[var(--text-secondary)] hover:border-indigo-500/35"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: col.color || "#6366f1" }}
                  />
                  {col.name}
                </button>
              );
            })}
            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-1 rounded-full border border-dashed border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-indigo-400 hover:border-indigo-500/50"
            >
              <Plus className="h-3 w-3" />
              Add Collection
            </button>
          </div>
        ) : null}
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            Posts Created
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{s?.totalGenerated ?? 0}</p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {s?.readyCount ?? 0} ready in queue
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <Send className="h-3.5 w-3.5 text-emerald-400" />
            Published
          </div>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-400">
            {s?.publishedCount ?? 0}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {s?.scheduledCount ?? 0} scheduled
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <Eye className="h-3.5 w-3.5 text-amber-400" />
            Avg Hook Score
          </div>
          <p className="mt-1 font-display text-2xl font-bold">
            {s?.avgHookScore ?? 0}
            <span className="text-xs font-normal text-[var(--text-muted)]">/100</span>
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">Scroll-stop power</p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <UserCheck className="h-3.5 w-3.5 text-sky-400" />
            Human Feel
          </div>
          <p className="mt-1 font-display text-2xl font-bold">
            {s?.avgHumanScore ?? 0}%
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {s?.avgDwellSeconds ?? 0}s est. dwell
          </p>
        </div>

        <div className="col-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:col-span-1">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <Bot className="h-3.5 w-3.5 text-violet-400" />
            Watchlist
          </div>
          <p className="mt-1 font-display text-2xl font-bold">
            {s?.totalAnalyzedSources ?? 0}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {s?.noiseBlocked ?? 0} spam blocked
          </p>
        </div>
      </div>

      {/* Main Dynamic Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Quality Trend Sparkline */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 font-display text-sm font-bold sm:text-base">
                <BarChart3 className="h-4 w-4 text-indigo-400" />
                Recent Post Quality Trend
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Scoped to {activeCollection?.name || "this collection"} only
              </p>
            </div>
            <Link
              href="/analytics"
              className="text-xs font-semibold text-indigo-400 hover:underline"
            >
              Full Analytics
            </Link>
          </div>

          {!analytics?.recentPerformance?.length ? (
            <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] text-center">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                No posts in this collection yet
              </p>
              <Link
                href="/studio"
                className="mt-2 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Generate First Post
              </Link>
            </div>
          ) : (
            <div className="flex h-44 items-end gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 px-3 pb-3 pt-5">
              {analytics.recentPerformance.map((item, idx) => (
                <div
                  key={item.id}
                  title={`${item.hookPreview} — Hook ${item.hookScore}, Human ${item.humanScore}%`}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                >
                  <div className="flex h-full w-full items-end justify-center gap-1">
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${Math.max(10, item.hookScore)}%` }}
                      transition={{ duration: 0.4, delay: idx * 0.03 }}
                      className="w-2.5 rounded-t bg-indigo-500 sm:w-3"
                    />
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${Math.max(10, item.humanScore)}%` }}
                      transition={{ duration: 0.4, delay: idx * 0.03 + 0.04 }}
                      className="w-2.5 rounded-t bg-emerald-500 sm:w-3"
                    />
                  </div>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Connected Channels + Auto-Pilot Card */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">
                Connected Channels
              </h2>
              {activeCollection ? (
                <button
                  type="button"
                  onClick={() => openEditModal(activeCollection)}
                  className="text-xs font-semibold text-indigo-400 hover:underline"
                >
                  Configure
                </button>
              ) : null}
            </div>
            <div className="space-y-2">
              {(
                [
                  {
                    name: "Facebook Page",
                    ok: Boolean(activeCollection?.platforms.facebook.configured),
                    detail: activeCollection?.platforms.facebook.configured
                      ? activeCollection.platforms.facebook.source === "env"
                        ? "Active via server .env"
                        : "Custom collection credentials"
                      : "Click Configure to connect Page ID & Token",
                  },
                  {
                    name: "Instagram Business & Reels",
                    ok: Boolean(activeCollection?.platforms.instagram.configured),
                    detail: activeCollection?.platforms.instagram.configured
                      ? activeCollection.platforms.instagram.viaLinkedFacebookPage
                        ? "Auto-linked via FB Page"
                        : "Ready for feed & reels"
                      : "Link IG Professional account or add ID",
                  },
                  {
                    name: "YouTube Shorts",
                    ok: Boolean(activeCollection?.platforms.youtube.configured),
                    detail: activeCollection?.platforms.youtube.configured
                      ? `Ready (${activeCollection.platforms.youtube.privacyStatus})`
                      : "Add Google OAuth credentials",
                  },
                ] as const
              ).map((ch) => (
                <div
                  key={ch.name}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {ch.name}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      {ch.detail}
                    </p>
                  </div>
                  {ch.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                      Setup
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 font-display text-sm font-bold">
                <Zap className="h-4 w-4 text-amber-400" />
                Collection Auto-Pilot
              </h2>
              <Link
                href="/agent"
                className="text-xs font-semibold text-indigo-400 hover:underline"
              >
                Manage
              </Link>
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              {autoConfig?.isRunning
                ? autoConfig.liveMessage || "Running automation cycle..."
                : autoConfig?.isEnabled &&
                    autoConfig.scheduleMode === "daily_times" &&
                    (autoConfig.dailyTimes?.length ?? 0) > 0
                  ? `Scheduled daily at ${autoConfig.dailyTimes!.map(formatTime12h).join(", ")} (${autoConfig.timezone === "Asia/Kolkata" ? "IST" : autoConfig.timezone || "IST"}) for ${activeCollection?.name || "this collection"}.`
                  : autoConfig?.isEnabled && autoConfig.intervalMinutes > 0
                    ? `Scheduled every ${autoConfig.intervalMinutes} min independently for ${activeCollection?.name || "this collection"}.`
                    : "Manual mode. Enable an independent Auto-Pilot schedule in Automation."}
            </p>
            {autoConfig?.isRunning ||
            autoConfig?.liveStage === "failed" ||
            autoConfig?.liveStage === "partial_error"
              ? (() => {
                  const mapped = buildAutomationWorkflowNodes({
                    liveStage: autoConfig.liveStage,
                    liveProgress: autoConfig.liveProgress,
                    liveMessage: autoConfig.liveMessage,
                    isRunning: Boolean(autoConfig.isRunning),
                    autoGenerateReels: autoConfig.autoGenerateReels,
                  });
                  return (
                    <div className="mt-3">
                      <WorkflowPipeline
                        compact
                        progressPct={mapped.progressPct}
                        statusLabel={
                          mapped.hasError && mapped.resolvedError
                            ? mapped.resolvedError
                            : autoConfig.liveMessage || "Running automation workflow..."
                        }
                        nodes={mapped.nodes}
                        isRunning={Boolean(autoConfig.isRunning)}
                        hasError={mapped.hasError}
                        hasPartialError={mapped.hasPartialError}
                        errorMessage={mapped.resolvedError}
                      />
                    </div>
                  );
                })()
              : autoConfig?.lastRunSummary
                ? (
                    <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <Clock className="h-3 w-3" />
                      {autoConfig.lastRunSummary}
                    </p>
                  )
                : null}
          </div>
        </div>
      </div>

      {/* Recent Posts + Quick Workflow Shortcuts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 font-display text-sm font-bold">
              <Archive className="h-4 w-4 text-indigo-400" />
              Recent Posts ({activeCollection?.name || "Active"})
            </h2>
            <Link
              href="/vault"
              className="text-xs font-semibold text-indigo-400 hover:underline"
            >
              Open Vault
            </Link>
          </div>
          {recentPosts.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No posts created for this collection yet.
            </p>
          ) : (
            <div className="space-y-2">
              {recentPosts.map((post) => (
                <Link
                  key={post._id}
                  href={`/studio?postId=${post._id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-3 transition hover:border-indigo-500/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 capitalize text-[var(--text-secondary)]">
                        {post.platform}
                      </span>
                      <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                        {post.language}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold capitalize ${
                          post.status === "posted"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-indigo-500/15 text-indigo-400"
                        }`}
                      >
                        {post.status}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)]">
                      {post.hookLine}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-4">
          <h2 className="mb-3 font-display text-sm font-bold">Quick Actions</h2>
          <div className="space-y-2">
            {[
              { href: "/studio", label: "Write & Render Reel", icon: Sparkles },
              { href: "/upload", label: "Manual Upload & AI Optimize", icon: Upload },
              { href: "/agent", label: "Watchlist & Auto-Pilot", icon: Bot },
              { href: "/voices", label: "Brand Voice Personas", icon: Mic2 },
              { href: "/collections", label: "Manage All Accounts", icon: Layers },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5 text-xs font-semibold transition hover:border-indigo-500/40"
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-4 w-4 text-indigo-400" />
                    {item.label}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
