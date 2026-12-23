"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  Check,
  Copy,
  Download,
  Eye,
  Loader2,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { PlatformPublishSelector } from "@frontend/components/shared/PlatformPublishSelector";
import { MobileFeedPreview } from "@frontend/components/studio/MobileFeedPreview";
import type { PublishTargetPlatform } from "@shared/constants";
import type { AnalyzedSourcePostDTO, GeneratedPostDTO } from "@shared/types";
import { mediaUrl } from "@frontend/lib/apiClient";

interface ComparisonModalProps {
  post: GeneratedPostDTO | null;
  onClose: () => void;
  onPublish: (
    id: string,
    scheduledFor?: string,
    platforms?: PublishTargetPlatform[]
  ) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export function ComparisonModal({
  post,
  onClose,
  onPublish,
  onDelete,
}: ComparisonModalProps) {
  const [scheduleInput, setScheduleInput] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPlatformPreview, setShowPlatformPreview] = useState(true);
  const [selectedPlatforms, setSelectedPlatforms] = useState<
    PublishTargetPlatform[]
  >(["facebook", "instagram", "youtube"]);

  if (!post) return null;

  const sourcePost =
    post.sourcePostId && typeof post.sourcePostId === "object"
      ? (post.sourcePostId as AnalyzedSourcePostDTO)
      : null;

  const fullCopy = [
    post.hookLine,
    post.postBody,
    post.engagementCta,
    (post.hashtags || []).join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");

  const handleCopy = async () => {
    await navigator.clipboard.writeText(fullCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleAction = async (scheduled?: string) => {
    setPublishing(true);
    try {
      await onPublish(post._id, scheduled, selectedPlatforms);
    } finally {
      setPublishing(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(post._id);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-5">
      <div className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xl sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase text-indigo-400">
                {post.origin === "agent" ? "Agent-Generated" : "Manual Studio"}
              </span>
              <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] capitalize text-[var(--text-secondary)]">
                {post.platform} · {post.status}
              </span>
            </div>
            <h3 className="mt-1 font-display text-base font-semibold">
              {sourcePost
                ? "Original Source vs. All-Platform Preview & Publishing"
                : "All-Platform Preview, Hashtags & Multi-Platform Publishing"}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPlatformPreview((s) => !s)}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-primary)] hover:border-indigo-500/40"
            >
              <Eye className="h-3.5 w-3.5 text-indigo-400" />
              {showPlatformPreview ? "Raw Copy View" : "Platform Previews"}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          className={`grid grid-cols-1 gap-5 ${
            sourcePost ? "lg:grid-cols-12" : "lg:grid-cols-1"
          }`}
        >
          {/* Left Column (Only when Agent-Originated): Original Source Insight */}
          {sourcePost ? (
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-4 lg:col-span-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Original Source Post ({sourcePost.platform})
                </span>
                {sourcePost.agentAnalysis ? (
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-500">
                    Worthiness: {sourcePost.agentAnalysis.worthinessScore}/100
                  </span>
                ) : null}
              </div>

              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
                {sourcePost.originalText}
              </p>

              {sourcePost.agentAnalysis ? (
                <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
                  <div>
                    <span className="font-semibold text-indigo-400">Core Topic: </span>
                    <span className="text-[var(--text-primary)]">
                      {sourcePost.agentAnalysis.coreTopic}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-indigo-400">
                      Why It Performed:{" "}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {sourcePost.agentAnalysis.whyItPerformed}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-indigo-400">
                      Recommended Fresh Angle:{" "}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {sourcePost.agentAnalysis.recommendedAngle}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Right Column: Live Multi-Platform Preview OR Raw View */}
          <div className={sourcePost ? "lg:col-span-7" : ""}>
            {showPlatformPreview ? (
              <MobileFeedPreview post={post} highlightedKeyword={null} />
            ) : (
              <div className="space-y-3 rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                    Your Original Post · {post.frameworkUsed}
                  </span>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span>Hook {post.analytics?.hookScore}/100</span>
                    <span>·</span>
                    <span>Human {post.analytics?.humanFeelScore}%</span>
                    <span>·</span>
                    <span>{post.analytics?.estimatedDwellSeconds}s dwell</span>
                  </div>
                </div>

                <div className="whitespace-pre-wrap rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 text-sm leading-relaxed text-[var(--text-primary)]">
                  {fullCopy}
                </div>

                {post.imageUrl ? (
                  <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    <img
                      src={mediaUrl(post.imageUrl)}
                      alt="Post visual"
                      className="max-h-80 w-full object-contain"
                    />
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>

        {/* Multi-Platform Target Selector */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-3">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            Publish Targets (Facebook · Instagram · YouTube Shorts):
          </span>
          <PlatformPublishSelector
            selected={selectedPlatforms}
            onChange={setSelectedPlatforms}
            publishResults={post.publishResults}
            hasVideo={Boolean(post.videoUrl)}
            compact
          />
        </div>

        {/* Footer Actions: Copy, Download, Studio, Publish Now, Schedule */}
        <div className="mt-4 flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 text-xs font-medium"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? "Copied" : "Copy Post"}
            </button>

            {post.imageUrl ? (
              <a
                href={mediaUrl(post.imageUrl)}
                download={`postlok-${post._id}.png`}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 text-xs font-medium"
              >
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </a>
            ) : null}

            <Link
              href={`/studio?postId=${post._id}`}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 text-xs font-medium"
            >
              Open in Studio
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>

            {onDelete ? (
              <button
                type="button"
                disabled={deleting || publishing}
                onClick={() => void handleDelete()}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Delete
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              value={scheduleInput}
              onChange={(e) => setScheduleInput(e.target.value)}
              className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none"
            />
            <button
              type="button"
              disabled={publishing || !scheduleInput}
              onClick={() => handleAction(scheduleInput)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/12 px-3.5 text-xs font-semibold text-indigo-400 transition hover:bg-indigo-500/20 disabled:opacity-50"
            >
              <Calendar className="h-3.5 w-3.5" />
              Schedule FB
            </button>

            <button
              type="button"
              disabled={publishing}
              onClick={() => handleAction()}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {publishing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Publish ({selectedPlatforms.map((p) => p.toUpperCase()).join(" + ")})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
