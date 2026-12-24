"use client";

import React, { useState } from "react";
import {
  Bookmark,
  Check,
  Copy,
  Film,
  Globe,
  Hash,
  Heart,
  MessageCircle,
  Repeat2,
  Send,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Video,
} from "lucide-react";
import {
  buildFacebookFormat,
  buildInstagramFormat,
  buildYouTubeFormat,
} from "@shared/platformFormatter";
import type { GeneratedPostDTO } from "@shared/types";
import { mediaUrl } from "@frontend/lib/apiClient";

type PreviewPlatform = "facebook" | "instagram" | "youtube" | "linkedin";

function renderHighlightedText(text: string, activeKeyword: string | null) {
  if (!activeKeyword) return text;
  const escaped = activeKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    part.toLowerCase() === activeKeyword.toLowerCase() ? (
      <mark
        key={idx}
        className="rounded bg-teal-500/25 px-1 text-teal-300 ring-1 ring-teal-500/40"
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
      : post.platform === "youtube"
        ? "youtube"
        : post.platform === "linkedin"
          ? "linkedin"
          : "facebook";

  const [previewPlatform, setPreviewPlatform] =
    useState<PreviewPlatform>(initialPreview);
  const [expanded, setExpanded] = useState(false);
  const [igViewMode, setIgViewMode] = useState<"reels" | "feed">(
    post.videoUrl ? "reels" : "feed"
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fbFmt = buildFacebookFormat(post);
  const igFmt = buildInstagramFormat(post);
  const ytFmt = buildYouTubeFormat(post);

  const brandName = pageHandle || "PostLok Studio";
  const handleSlug = brandName.toLowerCase().replace(/[^a-z0-9]+/g, "") || "postlok";

  const handleCopyBlock = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const foldLimit =
    previewPlatform === "instagram"
      ? 110
      : previewPlatform === "linkedin"
        ? 140
        : fbFmt.foldCharLimit;

  const activeFeedCopy =
    previewPlatform === "instagram" ? igFmt.fullCaption : fbFmt.text;

  const needsTruncation = activeFeedCopy.length > foldLimit;
  const visibleCopy =
    expanded || !needsTruncation
      ? activeFeedCopy
      : activeFeedCopy.slice(0, foldLimit).trimEnd();

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          All-Platform Live Preview &amp; Hashtags
        </span>
        <div className="grid w-full grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-1 sm:w-auto sm:grid-cols-4">
          {(
            [
              { id: "facebook", label: "Facebook" },
              { id: "instagram", label: "Instagram" },
              { id: "youtube", label: "YouTube" },
              { id: "linkedin", label: "LinkedIn" },
            ] as const
          ).map((plat) => (
            <button
              key={plat.id}
              type="button"
              onClick={() => {
                setPreviewPlatform(plat.id);
                setExpanded(false);
              }}
              className={`min-h-[36px] rounded-lg px-2 text-xs font-medium transition ${
                previewPlatform === plat.id
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {plat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Platform 1: YouTube Shorts Player + Studio Metadata */}
      {previewPlatform === "youtube" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 9:16 YouTube Shorts Frame */}
          <div className="flex justify-center lg:col-span-5">
            <div className="relative aspect-[9/16] w-full max-w-[270px] overflow-hidden rounded-3xl border border-zinc-800 bg-black text-white shadow-xl">
              {post.videoUrl ? (
                <video
                  src={mediaUrl(post.videoUrl)}
                  controls
                  muted
                  loop
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : post.imageUrl ? (
                <img
                  src={mediaUrl(post.imageUrl)}
                  alt="YouTube Shorts preview"
                  className="h-full w-full object-cover opacity-90"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-4 text-center text-xs text-zinc-400">
                  <Video className="mb-2 h-8 w-8 text-rose-500" />
                  Render your 9:16 FFmpeg Reel in Video Reel tab to preview Shorts playback.
                </div>
              )}

              {/* Shorts Overlay UI */}
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/65 to-transparent px-3.5 py-3">
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-600/90 px-2.5 py-0.5 text-[10px] font-bold tracking-wide">
                  <Video className="h-3 w-3" /> Shorts
                </span>
                <span className="rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-zinc-200">
                  {post.videoDurationSec || 15}s
                </span>
              </div>

              <div className="pointer-events-none absolute bottom-16 right-2.5 flex flex-col items-center gap-3 text-[10px] font-medium">
                <div className="flex flex-col items-center gap-0.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm">
                    <ThumbsUp className="h-4 w-4" />
                  </div>
                  <span>Like</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm">
                    <ThumbsDown className="h-4 w-4" />
                  </div>
                  <span>Dislike</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm">
                    <MessageCircle className="h-4 w-4" />
                  </div>
                  <span>Comments</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm">
                    <Share2 className="h-4 w-4" />
                  </div>
                  <span>Share</span>
                </div>
              </div>

              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3.5 pr-14">
                <div className="mb-1.5 flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold">
                    {brandName.slice(0, 2).toUpperCase()}
                  </div>
                  <span className="text-xs font-semibold">@{handleSlug}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-black">
                    Subscribe
                  </span>
                </div>
                <p className="line-clamp-2 text-xs font-medium leading-snug text-white">
                  {ytFmt.title}
                </p>
              </div>
            </div>
          </div>

          {/* YouTube Metadata, Description & Tags Preview */}
          <div className="space-y-3 lg:col-span-7">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
                  Shorts Title
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {ytFmt.titleCharCount} / {ytFmt.maxTitleChars} chars
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyBlock("yt-title", ytFmt.title)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-400 hover:underline"
                  >
                    {copiedKey === "yt-title" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>
              </div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">{ytFmt.title}</p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
                  YouTube Description &amp; #Shorts Hashtags
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {ytFmt.descriptionCharCount} / {ytFmt.maxDescriptionChars}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyBlock("yt-desc", ytFmt.description)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-400 hover:underline"
                  >
                    {copiedKey === "yt-desc" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>
              </div>
              <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                {ytFmt.description}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
                  YouTube Search Tags ({ytFmt.tags.length})
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {ytFmt.tagsCharCount} / {ytFmt.maxTagsChars} chars
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyBlock("yt-tags", ytFmt.tags.join(", "))}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-400 hover:underline"
                  >
                    {copiedKey === "yt-tags" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ytFmt.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-primary)]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Platform 2: Facebook / Instagram / LinkedIn Card + Platform Metadata */
        <div className="space-y-3">
          {previewPlatform === "instagram" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-500/20 bg-pink-500/5 px-3 py-2 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-pink-400">
                  Instagram {igViewMode === "reels" ? "9:16 Reel" : "Feed Post"}
                </span>
                <span className="text-[var(--text-muted)]">
                  · {igFmt.charCount}/{igFmt.maxChars} chars · {igFmt.hashtags.length}/{igFmt.maxHashtags} hashtags
                </span>
              </div>
              {post.videoUrl ? (
                <div className="flex gap-1 rounded-lg bg-[var(--bg-surface)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setIgViewMode("reels")}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                      igViewMode === "reels"
                        ? "bg-pink-500/20 text-pink-400"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    Reels View
                  </button>
                  <button
                    type="button"
                    onClick={() => setIgViewMode("feed")}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                      igViewMode === "feed"
                        ? "bg-pink-500/20 text-pink-400"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    Feed View
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Phone-framed Feed Card */}
          <div className="mx-auto max-w-[420px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-white text-zinc-900 shadow-md dark:bg-zinc-950 dark:text-zinc-100">
            {/* Card Header */}
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-600 text-xs font-bold text-white">
                  {brandName.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <p className="text-sm font-semibold leading-tight">
                    {previewPlatform === "instagram" ? `@${handleSlug}` : brandName}
                  </p>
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

            {/* Instagram puts media above caption */}
            {previewPlatform === "instagram" &&
            (post.videoUrl && igViewMode === "reels" ? (
              <div className="bg-black">
                <video
                  src={mediaUrl(post.videoUrl)}
                  controls
                  muted
                  loop
                  playsInline
                  className="mx-auto aspect-[9/16] max-h-[440px] w-full object-contain"
                />
              </div>
            ) : post.imageUrl ? (
              <div className="bg-zinc-100 dark:bg-zinc-900">
                <img
                  src={mediaUrl(post.imageUrl)}
                  alt="Generated social visual"
                  className="max-h-[460px] w-full object-cover"
                />
              </div>
            ) : null)}

            {/* Post Copy with Realistic "See More" Fold */}
            <div className="px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap">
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

            {/* FB / LinkedIn Media Placement */}
            {previewPlatform !== "instagram" &&
            (previewPlatform === "facebook" && post.videoUrl ? (
              <div className="relative border-y border-zinc-100 bg-black dark:border-zinc-900">
                <video
                  src={mediaUrl(post.videoUrl)}
                  controls
                  muted
                  loop
                  playsInline
                  className="mx-auto aspect-[9/16] max-h-[420px] w-full object-contain"
                />
                <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                  <Film className="h-3 w-3 text-sky-400" /> FB Reel MP4
                </span>
              </div>
            ) : post.imageUrl ? (
              <div className="border-y border-zinc-100 bg-zinc-100 dark:border-zinc-900 dark:bg-zinc-900">
                <img
                  src={mediaUrl(post.imageUrl)}
                  alt="Generated social visual"
                  className="max-h-[460px] w-full object-cover"
                />
              </div>
            ) : null)}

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

          {/* Platform Hashtag & Copy Strip */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-teal-400">
                <Hash className="h-3.5 w-3.5" />
                {previewPlatform === "instagram"
                  ? `Instagram Hashtags (${igFmt.hashtags.length})`
                  : `${previewPlatform} Hashtags (${fbFmt.hashtags.length})`}
              </span>
              <button
                type="button"
                onClick={() =>
                  handleCopyBlock(
                    "plat-copy",
                    previewPlatform === "instagram" ? igFmt.fullCaption : fbFmt.text
                  )
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-400 hover:underline"
              >
                {copiedKey === "plat-copy" ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Copy {previewPlatform} Caption
                  </>
                )}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(previewPlatform === "instagram"
                ? igFmt.hashtags
                : fbFmt.hashtags
              ).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-primary)]"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
