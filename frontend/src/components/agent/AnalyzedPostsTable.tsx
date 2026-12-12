"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ExternalLink,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { AnalyzedSourcePostDTO } from "@shared/types";

interface AnalyzedPostsTableProps {
  posts: AnalyzedSourcePostDTO[];
  rewritingId: string | null;
  onRewritePost: (id: string) => Promise<void>;
  onDeletePost: (id: string) => Promise<void>;
  onClearDemoPosts: () => Promise<void>;
}

type FilterTab = "all" | "analyzed" | "rewritten" | "skipped_noise";

export function AnalyzedPostsTable({
  posts,
  rewritingId,
  onRewritePost,
  onDeletePost,
  onClearDemoPosts,
}: AnalyzedPostsTableProps) {
  const [filter, setFilter] = useState<FilterTab>("all");
  const hasDemoPosts = posts.some((p) => p.externalPostId?.startsWith("demo-"));

  const filteredPosts = posts.filter((p) => {
    if (filter === "all") return true;
    return p.pipelineStatus === filter;
  });

  const counts = {
    all: posts.length,
    analyzed: posts.filter((p) => p.pipelineStatus === "analyzed").length,
    rewritten: posts.filter((p) => p.pipelineStatus === "rewritten").length,
    skipped_noise: posts.filter((p) => p.pipelineStatus === "skipped_noise").length,
  };

  return (
    <div className="space-y-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-semibold sm:text-base">
            Analyzed Feed &amp; Intelligence ({filteredPosts.length})
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Scored by Gemini for topic depth, ad/noise filtering, and fresh contrarian angles.
          </p>
        </div>

        {hasDemoPosts ? (
          <button
            type="button"
            onClick={onClearDemoPosts}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Old Sample Posts
          </button>
        ) : null}
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: "all", label: `All (${counts.all})` },
            { id: "analyzed", label: `Ready (${counts.analyzed})` },
            { id: "rewritten", label: `Rewritten (${counts.rewritten})` },
            { id: "skipped_noise", label: `Filtered Noise (${counts.skipped_noise})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[36px] rounded-full border px-3 text-xs font-medium transition ${
              filter === tab.id
                ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-400"
                : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filteredPosts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 p-6 text-center text-xs text-[var(--text-muted)]">
          No posts in this view. Add a YouTube, Bluesky, Reddit, or RSS/Substack source and click &ldquo;Run Sweep &amp; Auto-Post&rdquo;, or use &ldquo;Test with Pasted Post&rdquo;.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredPosts.map((item) => {
            const score = item.agentAnalysis?.worthinessScore ?? 0;
            const isNoise =
              item.pipelineStatus === "skipped_noise" ||
              item.agentAnalysis?.isNoiseOrAd;
            const sourceMeta =
              typeof item.sourceId === "object" && item.sourceId !== null
                ? item.sourceId
                : null;
            const isDemo = item.externalPostId?.startsWith("demo-");

            return (
              <div
                key={item._id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3.5 sm:p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-indigo-400">
                        {item.platform}
                      </span>
                      {sourceMeta ? (
                        <span className="truncate text-xs font-medium text-[var(--text-secondary)]">
                          {sourceMeta.name}
                        </span>
                      ) : null}
                      {isDemo ? (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                          Sample Demo
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isNoise
                            ? "bg-rose-500/15 text-rose-400"
                            : score >= 75
                              ? "bg-emerald-500/15 text-emerald-500"
                              : "bg-amber-500/15 text-amber-500"
                        }`}
                      >
                        Score: {score}/100
                      </span>
                      {isNoise ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-400">
                          <ShieldAlert className="h-3 w-3" />
                          Filtered Ad / Noise
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] capitalize text-[var(--text-muted)] ring-1 ring-[var(--border-subtle)]">
                          {item.pipelineStatus}
                        </span>
                      )}
                      {item.originalUrl && !item.originalUrl.includes("example.com") ? (
                        <a
                          href={item.originalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:underline"
                        >
                          Source <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>

                    <p className="line-clamp-3 break-words text-xs leading-relaxed text-[var(--text-primary)] sm:text-sm">
                      {item.originalText}
                    </p>

                    {item.agentAnalysis?.whyItPerformed ? (
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-2.5 text-xs">
                        <span className="font-semibold text-indigo-400">
                          Why it performed:{" "}
                        </span>
                        <span className="break-words text-[var(--text-secondary)]">
                          {item.agentAnalysis.whyItPerformed}
                        </span>
                        {item.agentAnalysis.recommendedAngle ? (
                          <p className="mt-1 break-words text-[11px] text-[var(--text-muted)]">
                            <strong className="text-[var(--text-secondary)]">
                              Fresh Angle:{" "}
                            </strong>
                            {item.agentAnalysis.recommendedAngle}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-stretch">
                    {item.generatedPostId ? (
                      <Link
                        href={`/studio?postId=${item.generatedPostId}`}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 text-xs font-semibold text-emerald-500 transition hover:bg-emerald-500/20"
                      >
                        Open Rewrite
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : null}

                    <div className="flex flex-1 gap-1.5 sm:flex-initial">
                      <button
                        type="button"
                        disabled={rewritingId === item._id}
                        onClick={() => onRewritePost(item._id)}
                        className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {rewritingId === item._id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {item.generatedPostId
                          ? "Regenerate"
                          : "Rewrite & Visual"}
                      </button>

                      <button
                        type="button"
                        title="Delete analyzed post"
                        onClick={() => onDeletePost(item._id)}
                        className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-rose-400 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
