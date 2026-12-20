"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  BarChart3,
  Clock,
  Eye,
  Flame,
  RefreshCw,
  Send,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { apiFetch } from "@frontend/lib/apiClient";

interface AnalyticsPayload {
  dbConfigured: boolean;
  summary: {
    totalGenerated: number;
    manualCount: number;
    agentCount: number;
    publishedCount: number;
    scheduledCount: number;
    readyCount: number;
    avgHookScore: number;
    avgHumanScore: number;
    avgDwellSeconds: number;
    totalAnalyzedSources: number;
    totalFetchedPosts: number;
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
    origin: string;
    status: string;
    language: string;
  }>;
  byLanguage: Array<{ name: string; count: number }>;
  byFramework: Array<{ name: string; count: number }>;
  byPlatform: Array<{ name: string; count: number }>;
  bySourcePlatform: Array<{ name: string; count: number }>;
  topPosts: Array<{
    _id: string;
    hookLine: string;
    platform: string;
    language: string;
    frameworkUsed: string;
    status: string;
    origin: string;
    hookScore: number;
    humanFeelScore: number;
    estimatedDwellSeconds: number;
  }>;
}

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/analytics", { cache: "no-store" });
      const json = (await res.json()) as AnalyticsPayload;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const s = data?.summary;
  const maxFunnel = Math.max(
    1,
    s?.totalFetchedPosts || 0,
    s?.totalGenerated || 0,
    s?.publishedCount || 0
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            <BarChart3 className="h-5 w-5 shrink-0 text-indigo-400" />
            Post Analytics &amp; Performance Graphs
            <ActiveCollectionBadge />
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Visual breakdown of Hook Scores, Human Feel, Dwell Time, Hindi/English mix, and Facebook publishing funnel.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAnalytics}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-semibold hover:border-indigo-500/40"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh Graphs
        </button>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-56 animate-pulse rounded-2xl bg-[var(--bg-surface)]"
            />
          ))}
        </div>
      ) : data && s ? (
        <>
          {/* Top KPI Row */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                Total Created
              </div>
              <p className="mt-1 font-display text-2xl font-bold">{s.totalGenerated}</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {s.agentCount} Agent · {s.manualCount} Studio
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Eye className="h-3.5 w-3.5 text-amber-400" />
                Avg Hook Score
              </div>
              <p className="mt-1 font-display text-2xl font-bold">
                {s.avgHookScore}
                <span className="text-xs font-normal text-[var(--text-muted)]">/100</span>
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">125-char fold power</p>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                Avg Human Feel
              </div>
              <p className="mt-1 font-display text-2xl font-bold">
                {s.avgHumanScore}
                <span className="text-xs font-normal text-[var(--text-muted)]">%</span>
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">Zero-AI-slop verified</p>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Clock className="h-3.5 w-3.5 text-sky-400" />
                Avg Est. Dwell
              </div>
              <p className="mt-1 font-display text-2xl font-bold">{s.avgDwellSeconds}s</p>
              <p className="text-[11px] text-[var(--text-muted)]">FB feed read depth</p>
            </div>

            <div className="col-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:col-span-1">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Send className="h-3.5 w-3.5 text-emerald-500" />
                Published to FB
              </div>
              <p className="mt-1 font-display text-2xl font-bold text-emerald-400">
                {s.publishedCount}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {s.readyCount} ready · {s.scheduledCount} scheduled
              </p>
            </div>
          </div>

          {/* Main Graphical Charts Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Chart 1: Hook Score vs Human Feel Across Recent Posts */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-7">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-semibold sm:text-base">
                    Post Engagement Quality Trend (Recent {data.recentPerformance.length})
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Comparing Hook Score (Indigo) vs. Human Feel % (Emerald) per post
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> Hook
                  </span>
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Human
                  </span>
                </div>
              </div>

              {data.recentPerformance.length === 0 ? (
                <div className="flex h-52 items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                  Generate posts in Studio or Automation to visualize your quality trend.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex h-52 items-end gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-3 pb-3 pt-6">
                    {data.recentPerformance.map((item, idx) => (
                      <div
                        key={item.id}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        className="group relative flex h-full flex-1 flex-col items-center justify-end gap-1"
                      >
                        <div className="flex h-full w-full items-end justify-center gap-1">
                          <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: `${Math.max(8, item.hookScore)}%` }}
                            transition={{ duration: 0.45, delay: idx * 0.03 }}
                            className="w-2.5 rounded-t-md bg-indigo-500/90 transition group-hover:bg-indigo-400 sm:w-3.5"
                          />
                          <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: `${Math.max(8, item.humanScore)}%` }}
                            transition={{ duration: 0.45, delay: idx * 0.03 + 0.05 }}
                            className="w-2.5 rounded-t-md bg-emerald-500/85 transition group-hover:bg-emerald-400 sm:w-3.5"
                          />
                        </div>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {item.label}
                        </span>
                      </div>
                    ))}
                  </div>

                  {hoveredIdx !== null && data.recentPerformance[hoveredIdx] ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/5 px-3 py-2 text-xs">
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {data.recentPerformance[hoveredIdx].hookPreview}...
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                        Hook {data.recentPerformance[hoveredIdx].hookScore} · Human{" "}
                        {data.recentPerformance[hoveredIdx].humanScore}% ·{" "}
                        {data.recentPerformance[hoveredIdx].dwellSeconds}s dwell ·{" "}
                        {data.recentPerformance[hoveredIdx].language}
                      </span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Hover or tap any bar pair to inspect the post hook &amp; dwell metrics.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Chart 2: Automation & Publishing Funnel */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-5">
              <div className="mb-4">
                <h2 className="font-display text-sm font-semibold sm:text-base">
                  Autonomous Pipeline Funnel
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  End-to-end conversion from fetched posts to Facebook Page
                </p>
              </div>

              <div className="space-y-3.5">
                {[
                  {
                    label: "Fetched & Analyzed Source Posts",
                    value: s.totalFetchedPosts,
                    color: "from-sky-500 to-indigo-500",
                  },
                  {
                    label: "Noise & Ads Automatically Blocked",
                    value: s.noiseBlocked,
                    color: "from-rose-500 to-amber-500",
                  },
                  {
                    label: "Original Posts Rewritten & Crafted",
                    value: s.totalGenerated,
                    color: "from-indigo-500 to-violet-500",
                  },
                  {
                    label: "Published Directly to Facebook",
                    value: s.publishedCount,
                    color: "from-emerald-500 to-teal-500",
                  },
                ].map((stage) => {
                  const pct = Math.min(
                    100,
                    Math.max(stage.value > 0 ? 8 : 0, Math.round((stage.value / maxFunnel) * 100))
                  );
                  return (
                    <div key={stage.label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-secondary)]">
                          {stage.label}
                        </span>
                        <span className="font-display font-bold text-[var(--text-primary)]">
                          {stage.value}
                        </span>
                      </div>
                      <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.5 }}
                          className={`h-full rounded-full bg-gradient-to-r ${stage.color}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Chart 3: Language Distribution */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-6">
              <h2 className="mb-3 font-display text-sm font-semibold sm:text-base">
                Output Language Distribution
              </h2>
              {data.byLanguage.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No posts yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.byLanguage.map((item) => {
                    const pct = s.totalGenerated
                      ? Math.round((item.count / s.totalGenerated) * 100)
                      : 0;
                    return (
                      <div key={item.name} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium">{item.name}</span>
                          <span className="text-[var(--text-muted)]">
                            {item.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Chart 4: Structural Frameworks Used */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-6">
              <h2 className="mb-3 font-display text-sm font-semibold sm:text-base">
                Anti-Repetition Framework Mix
              </h2>
              {data.byFramework.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No posts yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.byFramework.map((item) => {
                    const pct = s.totalGenerated
                      ? Math.round((item.count / s.totalGenerated) * 100)
                      : 0;
                    return (
                      <div key={item.name} className="space-y-1">
                        <div className="flex justify-between gap-2 text-xs">
                          <span className="truncate font-medium">{item.name}</span>
                          <span className="shrink-0 text-[var(--text-muted)]">
                            {item.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                          <div
                            className="h-full rounded-full bg-violet-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Top Performing Posts Leaderboard */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="flex items-center gap-1.5 font-display text-sm font-semibold sm:text-base">
                  <Flame className="h-4 w-4 text-amber-500" />
                  Top Performing Hooks Leaderboard
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Ranked by combined Hook Power and Human Readability
                </p>
              </div>
              <Link
                href="/vault"
                className="text-xs font-semibold text-indigo-400 hover:underline"
              >
                View All in Vault
              </Link>
            </div>

            {data.topPosts.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No generated posts to rank yet.
              </p>
            ) : (
              <div className="space-y-2">
                {data.topPosts.map((p, idx) => (
                  <Link
                    key={p._id}
                    href={`/studio?postId=${p._id}`}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 transition hover:border-indigo-500/40 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-bold text-indigo-400">
                          #{idx + 1}
                        </span>
                        <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 capitalize text-[var(--text-secondary)]">
                          {p.platform}
                        </span>
                        <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                          {p.language}
                        </span>
                        <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 capitalize text-[var(--text-muted)]">
                          {p.status}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
                        {p.hookLine}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-3 text-xs">
                      <span className="font-medium text-indigo-400">
                        Hook {p.hookScore}
                      </span>
                      <span className="font-medium text-emerald-500">
                        Human {p.humanFeelScore}%
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {p.estimatedDwellSeconds}s
                      </span>
                      <ArrowUpRight className="h-4 w-4 text-[var(--text-muted)]" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
