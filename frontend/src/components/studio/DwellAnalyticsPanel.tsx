"use client";

import React from "react";
import { Clock, Eye, Sparkles, Tag, UserCheck } from "lucide-react";
import type { GeneratedPostDTO } from "@shared/types";

export function DwellAnalyticsPanel({
  post,
  activeKeyword,
  onSelectKeyword,
}: {
  post: GeneratedPostDTO;
  activeKeyword: string | null;
  onSelectKeyword: (kw: string | null) => void;
}) {
  const analytics = post.analytics;

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Dwell-Time &amp; SEO Intelligence
        </span>
        <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-500">
          {analytics.readabilityGrade}
        </span>
      </div>

      {/* 3 Primary Metric Tiles */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <Eye className="h-3.5 w-3.5 text-indigo-400" />
            Hook Score
          </div>
          <p className="mt-1 font-display text-xl font-bold text-[var(--text-primary)]">
            {analytics.hookScore}
            <span className="text-xs font-normal text-[var(--text-muted)]">/100</span>
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
            Human Feel
          </div>
          <p className="mt-1 font-display text-xl font-bold text-[var(--text-primary)]">
            {analytics.humanFeelScore}
            <span className="text-xs font-normal text-[var(--text-muted)]">%</span>
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            Est. Dwell
          </div>
          <p className="mt-1 font-display text-xl font-bold text-[var(--text-primary)]">
            {analytics.estimatedDwellSeconds}s
          </p>
        </div>
      </div>

      {/* Interactive Keyword Highlight Pills */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Tag className="h-3.5 w-3.5 text-indigo-400" />
            Woven Discovery Keywords (tap to highlight in preview)
          </span>
          {activeKeyword ? (
            <button
              type="button"
              onClick={() => onSelectKeyword(null)}
              className="text-[11px] text-indigo-400 hover:underline"
            >
              Clear
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(post.keywordsUsed || []).map((kw) => {
            const selected = activeKeyword === kw;
            return (
              <button
                key={kw}
                type="button"
                onClick={() => onSelectKeyword(selected ? null : kw)}
                className={`min-h-[34px] rounded-full border px-3 text-xs font-medium transition ${
                  selected
                    ? "border-indigo-500 bg-indigo-500/20 text-indigo-300"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] hover:border-indigo-500/40"
                }`}
              >
                {kw}
              </button>
            );
          })}
        </div>
      </div>

      {/* Why This Works */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
          Why this works
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          {analytics.whyItWorks}
        </p>
      </div>
    </div>
  );
}
