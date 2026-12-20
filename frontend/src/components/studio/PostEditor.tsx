"use client";

import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Flame,
  Hash,
  Heart,
  Loader2,
  RefreshCw,
  Scissors,
  Sparkles,
  Type as TypeIcon,
  Video,
} from "lucide-react";
import { FACEBOOK_FOLD_CHAR_LIMIT } from "@shared/constants";
import {
  buildInstagramFormat,
  buildYouTubeFormat,
} from "@shared/platformFormatter";
import type { GeneratedPostDTO, RefineAction } from "@shared/types";

interface PostEditorProps {
  post: GeneratedPostDTO;
  isRefining: boolean;
  onUpdateFields: (
    patch: Partial<
      Pick<
        GeneratedPostDTO,
        | "hookLine"
        | "postBody"
        | "engagementCta"
        | "hashtags"
        | "youtubeTitle"
        | "youtubeDescription"
        | "youtubeTags"
        | "instagramHashtags"
      >
    >
  ) => void;
  onRefine: (action: RefineAction) => void;
  onCopyFullPost: () => void;
  copied: boolean;
}

export function PostEditor({
  post,
  isRefining,
  onUpdateFields,
  onRefine,
  onCopyFullPost,
  copied,
}: PostEditorProps) {
  const [showAlternateHooks, setShowAlternateHooks] = useState(false);
  const [showPlatformMeta, setShowPlatformMeta] = useState(false);

  const igPreview = buildInstagramFormat(post);
  const ytPreview = buildYouTubeFormat(post);
  const hookLength = post.hookLine.length;
  const overFold = hookLength > FACEBOOK_FOLD_CHAR_LIMIT;

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
            {post.frameworkUsed}
          </span>
          <p className="text-xs text-[var(--text-muted)]">
            Opening: {post.openingPattern}
          </p>
        </div>

        <button
          type="button"
          onClick={onCopyFullPost}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-indigo-500/40"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy Post
            </>
          )}
        </button>
      </div>

      {/* 1-Click Refinement Bar */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={isRefining}
          onClick={() => {
            setShowAlternateHooks((s) => !s);
          }}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 text-xs font-semibold text-indigo-500 transition hover:bg-indigo-500/20 dark:text-indigo-300"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Swap Hook ({post.alternateHooks?.length || 0})
        </button>
        <button
          type="button"
          disabled={isRefining}
          onClick={() => onRefine("spicier_hook")}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          {isRefining ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Flame className="h-3.5 w-3.5 text-amber-500" />
          )}
          Make Hook Spicier
        </button>
        <button
          type="button"
          disabled={isRefining}
          onClick={() => onRefine("simpler_words")}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <TypeIcon className="h-3.5 w-3.5 text-sky-400" />
          Simpler Words
        </button>
        <button
          type="button"
          disabled={isRefining}
          onClick={() => onRefine("more_emotion")}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <Heart className="h-3.5 w-3.5 text-rose-400" />
          More Emotion
        </button>
        <button
          type="button"
          disabled={isRefining}
          onClick={() => onRefine("shorten_30")}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <Scissors className="h-3.5 w-3.5 text-emerald-400" />
          Shorten 30%
        </button>
      </div>

      {/* Alternate Hooks Drawer */}
      {showAlternateHooks ? (
        <div className="space-y-2 rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-400">
              Click an alternate hook to swap instantly
            </span>
            <button
              type="button"
              disabled={isRefining}
              onClick={() => onRefine("swap_hook")}
              className="flex items-center gap-1 text-xs font-medium text-indigo-400 hover:underline"
            >
              <Sparkles className="h-3 w-3" />
              Generate 3 fresh hooks
            </button>
          </div>
          <div className="space-y-1.5">
            {(post.alternateHooks || []).map((hook, idx) => (
              <button
                key={`${idx}-${hook.slice(0, 12)}`}
                type="button"
                onClick={() => {
                  onUpdateFields({ hookLine: hook });
                  setShowAlternateHooks(false);
                }}
                className="block min-h-[44px] w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left text-xs text-[var(--text-primary)] transition hover:border-indigo-500/50"
              >
                {hook}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Hook Line with Live 125-char "See More" Fold Indicator */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label className="text-xs font-medium text-[var(--text-secondary)]">
            Hook Line (Above &ldquo;See more&rdquo; fold)
          </label>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              overFold
                ? "bg-amber-500/15 text-amber-500"
                : "bg-emerald-500/15 text-emerald-500"
            }`}
          >
            {hookLength} / {FACEBOOK_FOLD_CHAR_LIMIT} chars{" "}
            {overFold ? "· Truncates" : "· Fits above fold"}
          </span>
        </div>
        <textarea
          rows={2}
          value={post.hookLine}
          onChange={(e) => onUpdateFields({ hookLine: e.target.value })}
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3 text-sm font-medium text-[var(--text-primary)] outline-none focus:border-indigo-500"
        />
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className={`h-full transition-all ${
              overFold ? "bg-amber-500" : "bg-emerald-500"
            }`}
            style={{
              width: `${Math.min(100, (hookLength / FACEBOOK_FOLD_CHAR_LIMIT) * 100)}%`,
            }}
          />
        </div>
      </div>

      {/* Main Body */}
      <div>
        <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
          Post Body (Dwell-Time Pacing)
        </label>
        <textarea
          rows={8}
          value={post.postBody}
          onChange={(e) => onUpdateFields({ postBody: e.target.value })}
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3 text-sm leading-relaxed text-[var(--text-primary)] outline-none focus:border-indigo-500"
        />
      </div>

      {/* Engagement CTA & Hashtags */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Comment Trigger / CTA
          </label>
          <input
            type="text"
            value={post.engagementCta}
            onChange={(e) => onUpdateFields({ engagementCta: e.target.value })}
            className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-500"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Hashtags
          </label>
          <input
            type="text"
            value={(post.hashtags || []).join(" ")}
            onChange={(e) =>
              onUpdateFields({
                hashtags: e.target.value
                  .split(/\s+/)
                  .map((h) => h.trim())
                  .filter(Boolean),
              })
            }
            className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Expandable Instagram & YouTube Shorts Platform Metadata Editor */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35">
        <button
          type="button"
          onClick={() => setShowPlatformMeta((s) => !s)}
          className="flex min-h-[44px] w-full items-center justify-between px-3.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <span className="flex items-center gap-2">
            <Video className="h-4 w-4 text-rose-400" />
            Platform SEO, Hashtags &amp; Titles (Instagram &amp; YouTube Shorts)
          </span>
          {showPlatformMeta ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>

        {showPlatformMeta ? (
          <div className="space-y-3 border-t border-[var(--border-subtle)] p-3.5">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="flex items-center gap-1 text-xs font-medium text-pink-400">
                  <Hash className="h-3.5 w-3.5" />
                  Instagram Hashtags ({igPreview.hashtags.length} / 30)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateFields({
                      instagramHashtags: buildInstagramFormat({
                        ...post,
                        instagramHashtags: [],
                      }).hashtags,
                    })
                  }
                  className="text-[11px] font-medium text-indigo-400 hover:underline"
                >
                  Auto-fill IG Tags
                </button>
              </div>
              <input
                type="text"
                value={(post.instagramHashtags?.length
                  ? post.instagramHashtags
                  : igPreview.hashtags
                ).join(" ")}
                onChange={(e) =>
                  onUpdateFields({
                    instagramHashtags: e.target.value
                      .split(/\s+/)
                      .map((h) => h.trim())
                      .filter(Boolean),
                  })
                }
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] outline-none focus:border-pink-500"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-rose-400">
                  YouTube Shorts Title (incl. #Shorts)
                </label>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {(post.youtubeTitle || ytPreview.title).length} / 100 chars
                </span>
              </div>
              <input
                type="text"
                maxLength={100}
                value={post.youtubeTitle ?? ytPreview.title}
                onChange={(e) =>
                  onUpdateFields({ youtubeTitle: e.target.value })
                }
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-rose-400">
                  YouTube Shorts Description
                </label>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {(post.youtubeDescription || ytPreview.description).length} / 5000
                </span>
              </div>
              <textarea
                rows={4}
                value={post.youtubeDescription ?? ytPreview.description}
                onChange={(e) =>
                  onUpdateFields({ youtubeDescription: e.target.value })
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-rose-400">
                  YouTube Search Tags (comma-separated)
                </label>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {ytPreview.tagsCharCount} / 500 chars
                </span>
              </div>
              <input
                type="text"
                value={(post.youtubeTags?.length
                  ? post.youtubeTags
                  : ytPreview.tags
                ).join(", ")}
                onChange={(e) =>
                  onUpdateFields({
                    youtubeTags: e.target.value
                      .split(",")
                      .map((t) => t.trim())
                      .filter(Boolean),
                  })
                }
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] outline-none focus:border-rose-500"
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
