"use client";

import React, { useState } from "react";
import {
  Bookmark,
  Globe,
  Heart,
  MessageCircle,
  Repeat2,
  Send,
  Share2,
  ThumbsUp,
} from "lucide-react";
import { FACEBOOK_FOLD_CHAR_LIMIT } from "@shared/constants";
import type { GeneratedPostDTO } from "@shared/types";
import { mediaUrl } from "@frontend/lib/apiClient";

type PreviewPlatform = "facebook" | "instagram" | "linkedin";

function renderHighlightedText(text: string, activeKeyword: string | null) {
  if (!activeKeyword) return text;
  const escaped = activeKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    part.toLowerCase() === activeKeyword.toLowerCase() ? (
      <mark
        key={idx}
        className="rounded bg-indigo-500/25 px-1 text-indigo-300 ring-1 ring-indigo-500/40"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export function MobileFeedPreview({
  post,
  pageHandle,
  highlightedKeyword,
}: {
  post: GeneratedPostDTO;
  pageHandle?: string;
  highlightedKeyword: string | null;
}) {
  const initialPreview: PreviewPlatform =
    post.platform === "instagram"
      ? "instagram"
      : post.platform === "linkedin"
        ? "linkedin"
        : "facebook";

  const [previewPlatform, setPreviewPlatform] =
    useState<PreviewPlatform>(initialPreview);
  const [expanded, setExpanded] = useState(false);

  const fullCopy = [
    post.hookLine,
    post.postBody,
    post.engagementCta,
    (post.hashtags || []).join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");

  const foldLimit =
    previewPlatform === "instagram"
      ? 110
      : previewPlatform === "linkedin"
        ? 140
        : FACEBOOK_FOLD_CHAR_LIMIT;

  const needsTruncation = fullCopy.length > foldLimit;
  const visibleCopy =
    expanded || !needsTruncation ? fullCopy : fullCopy.slice(0, foldLimit).trimEnd();

  const brandName = pageHandle || "PulseCraft Studio";

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Live Mobile Feed Preview
        </span>
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-1">
          {(["facebook", "instagram", "linkedin"] as const).map((plat) => (
            <button
              key={plat}
              type="button"
              onClick={() => {
                setPreviewPlatform(plat);
                setExpanded(false);
              }}
              className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium capitalize transition ${
                previewPlatform === plat
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {plat}
            </button>
          ))}
        </div>
      </div>

      {/* Phone-framed Feed Card */}
      <div className="mx-auto max-w-[420px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-white text-zinc-900 shadow-md dark:bg-zinc-950 dark:text-zinc-100">
        {/* Card Header */}
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white">
              {brandName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight">{brandName}</p>
              <p className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>Just now</span>
                <span>·</span>
                <Globe className="h-3 w-3" />
              </p>
            </div>
          </div>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium uppercase text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
            {previewPlatform}
          </span>
        </div>

        {/* Instagram puts image above caption; FB/LinkedIn put copy first */}
        {previewPlatform === "instagram" && post.imageUrl ? (
          <div className="bg-zinc-100 dark:bg-zinc-900">
            <img
              src={mediaUrl(post.imageUrl)}
              alt="Generated social visual"
              className="max-h-[460px] w-full object-cover"
            />
          </div>
        ) : null}

        {/* Post Copy with Realistic "See More" Fold */}
        <div className="px-4 pb-3 text-[13.5px] leading-relaxed whitespace-pre-wrap">
          {renderHighlightedText(visibleCopy, highlightedKeyword)}
          {needsTruncation && !expanded ? (
            <>
              {"... "}
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="font-semibold text-zinc-500 hover:underline dark:text-zinc-400"
              >
                See more
              </button>
            </>
          ) : needsTruncation && expanded ? (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="ml-2 text-xs font-medium text-zinc-500 hover:underline dark:text-zinc-400"
            >
              Show less
            </button>
          ) : null}
        </div>

        {/* FB / LinkedIn Image Placement */}
        {previewPlatform !== "instagram" && post.imageUrl ? (
          <div className="border-y border-zinc-100 bg-zinc-100 dark:border-zinc-900 dark:bg-zinc-900">
            <img
              src={mediaUrl(post.imageUrl)}
              alt="Generated social visual"
              className="max-h-[460px] w-full object-cover"
            />
          </div>
        ) : null}

        {/* Reaction Bar */}
        <div className="border-t border-zinc-100 px-4 py-2.5 dark:border-zinc-900">
          {previewPlatform === "instagram" ? (
            <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-400">
              <div className="flex items-center gap-4">
                <Heart className="h-5 w-5" />
                <MessageCircle className="h-5 w-5" />
                <Send className="h-5 w-5" />
              </div>
              <Bookmark className="h-5 w-5" />
            </div>
          ) : previewPlatform === "linkedin" ? (
            <div className="grid grid-cols-4 gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              <div className="flex items-center justify-center gap-1.5 py-1.5">
                <ThumbsUp className="h-4 w-4" /> Like
              </div>
              <div className="flex items-center justify-center gap-1.5 py-1.5">
                <MessageCircle className="h-4 w-4" /> Comment
              </div>
              <div className="flex items-center justify-center gap-1.5 py-1.5">
                <Repeat2 className="h-4 w-4" /> Repost
              </div>
              <div className="flex items-center justify-center gap-1.5 py-1.5">
                <Send className="h-4 w-4" /> Send
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              <div className="flex items-center justify-center gap-1.5 py-1.5">
                <ThumbsUp className="h-4 w-4" /> Like
              </div>
              <div className="flex items-center justify-center gap-1.5 py-1.5">
                <MessageCircle className="h-4 w-4" /> Comment
              </div>
              <div className="flex items-center justify-center gap-1.5 py-1.5">
                <Share2 className="h-4 w-4" /> Share
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
