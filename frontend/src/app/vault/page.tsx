"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowUpRight,
  Columns2,
  Copy,
  Download,
  Search,
  Send,
  Star,
  Trash2,
} from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { useConfirmDelete } from "@frontend/components/layout/ConfirmDeleteProvider";
import { useConfirmPublish } from "@frontend/components/layout/ConfirmPublishProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import { ComparisonModal } from "@frontend/components/vault/ComparisonModal";
import { apiFetch, mediaUrl } from "@frontend/lib/apiClient";
import type { PublishTargetPlatform } from "@shared/constants";
import type { GeneratedPostDTO, PlatformPublishOutcome } from "@shared/types";

export default function VaultPage() {
  const { toast } = useToast();
  const { confirmDelete } = useConfirmDelete();
  const { confirmPublish } = useConfirmPublish();
  const { refreshCollections } = useCollections();
  const [posts, setPosts] = useState<GeneratedPostDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const [origin, setOrigin] = useState("all");
  const [status, setStatus] = useState("all");
  const [platform, setPlatform] = useState("all");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedPost, setSelectedPost] = useState<GeneratedPostDTO | null>(null);

  const loadVault = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (origin !== "all") params.set("origin", origin);
      if (status !== "all") params.set("status", status);
      if (platform !== "all") params.set("platform", platform);
      if (favoriteOnly) params.set("favorite", "true");
      if (search.trim()) params.set("q", search.trim());

      const res = await apiFetch(`/api/vault?${params.toString()}`);
      const data = await res.json();
      if (Array.isArray(data.posts)) {
        setPosts(data.posts);
      }
    } catch {
      toast({ title: "Failed to load Content Vault", kind: "error" });
    } finally {
      setLoading(false);
    }
  }, [origin, status, platform, favoriteOnly, search, toast]);

  useEffect(() => {
    loadVault();
  }, [loadVault]);

  const handleToggleFavorite = async (post: GeneratedPostDTO) => {
    const nextFav = !post.isFavorite;
    const res = await apiFetch(`/api/vault/${post._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isFavorite: nextFav }),
    });
    if (res.ok) {
      setPosts((prev) =>
        prev.map((p) => (p._id === post._id ? { ...p, isFavorite: nextFav } : p))
      );
    }
  };

  const handleDelete = async (id: string) => {
    const target = posts.find((p) => p._id === id);
    confirmDelete({
      title: "Delete Post from Vault?",
      description:
        "This permanently removes the post and its unreferenced generated visuals or Reels from MongoDB and storage.",
      itemLabel: target?.hookLine || "Selected post",
      details: [
        "Deletes post document from MongoDB",
        "Unlinks or resets any connected Analyzed Source Post",
        "Deletes unreferenced local generated images & MP4 files",
      ],
      confirmLabel: "Delete Permanently",
      onConfirm: async () => {
        const res = await apiFetch(`/api/vault/${id}`, { method: "DELETE" });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          toast({
            title: "Delete failed",
            description: data.error || "Could not delete post from database.",
            kind: "error",
          });
          throw new Error(data.error || "Delete failed");
        }
        setPosts((prev) => prev.filter((p) => p._id !== id));
        if (selectedPost?._id === id) setSelectedPost(null);
        void refreshCollections();
        toast({ title: "Post deleted from database", kind: "info" });
      },
    });
  };

  const handleCopy = async (post: GeneratedPostDTO) => {
    const text = [
      post.hookLine,
      post.postBody,
      post.engagementCta,
      (post.hashtags || []).join(" "),
    ]
      .filter(Boolean)
      .join("\n\n");
    await navigator.clipboard.writeText(text);
    toast({ title: "Copied post to clipboard", kind: "success" });
  };

  const handlePublish = async (
    id: string,
    scheduledFor?: string,
    platforms: PublishTargetPlatform[] = ["facebook"]
  ) => {
    const target = posts.find((p) => p._id === id);
    if (platforms.length === 0) {
      toast({ title: "Select at least one platform to publish", kind: "info" });
      return;
    }

    confirmPublish({
      title: scheduledFor
        ? "Review & Confirm Schedule"
        : "Review & Confirm Publish",
      description:
        "Review the selected account, platforms, and hook below before publishing from Content Vault.",
      platforms,
      hookLine: target?.hookLine,
      youtubeTitle: target?.youtubeTitle,
      mediaLabel: target?.videoUrl
        ? "Post + 9:16 FFmpeg MP4 Reel"
        : target?.imageUrl
          ? "Post + Visual"
          : "Text Post",
      scheduledFor,
      onReviewPreview: target ? () => setSelectedPost(target) : undefined,
      onConfirm: async () => {
        const res = await apiFetch(`/api/vault/${id}/publish`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(scheduledFor ? { scheduledFor } : {}),
            platforms,
          }),
        });
        const data = (await res.json()) as {
          post?: GeneratedPostDTO;
          outcomes?: PlatformPublishOutcome[];
          error?: string;
          publishResult?: { platformPostId?: string };
        };
        if (data.post) {
          setPosts((prev) => prev.map((p) => (p._id === id ? data.post! : p)));
          if (selectedPost?._id === id) setSelectedPost(data.post);
        }
        if (!res.ok) {
          toast({
            title: "Publish failed",
            description: data.error,
            kind: "error",
          });
          throw new Error(data.error || "Publish failed");
        }

        void refreshCollections();
        const summary = Array.isArray(data.outcomes)
          ? data.outcomes
              .map((o) =>
                o.ok
                  ? `${o.platform.toUpperCase()}: Posted`
                  : `${o.platform.toUpperCase()}: ${o.error || "Failed"}`
              )
              .join(" · ")
          : `Post ID: ${data.publishResult?.platformPostId}`;
        const anyFailed = data.outcomes?.some((o) => !o.ok);

        toast({
          title: scheduledFor
            ? "Scheduled on Facebook Page"
            : anyFailed
              ? "Published with partial warnings"
              : "Published Successfully",
          description: summary,
          kind: anyFailed ? "info" : "success",
        });
      },
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            <Archive className="h-5 w-5 shrink-0 text-indigo-400" />
            Content Vault &amp; Publishing Queue
            <ActiveCollectionBadge />
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Review manual and autonomous agent posts, compare source insights, and publish or schedule to Facebook.
          </p>
        </div>

        <Link
          href="/studio"
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
        >
          + Create Post
        </Link>
      </div>

      {/* Dynamic Pipeline Quick-Filter Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          { label: "Total Posts", value: posts.length, nextStatus: "all" },
          {
            label: "Ready to Publish",
            value: posts.filter((p) => p.status === "ready").length,
            nextStatus: "ready",
          },
          {
            label: "Scheduled",
            value: posts.filter((p) => p.status === "scheduled").length,
            nextStatus: "scheduled",
          },
          {
            label: "Published FB",
            value: posts.filter((p) => p.status === "posted").length,
            nextStatus: "posted",
          },
        ].map((tile) => (
          <button
            key={tile.label}
            type="button"
            onClick={() => setStatus(tile.nextStatus)}
            className={`rounded-2xl border p-3.5 text-left transition ${
              status === tile.nextStatus && tile.nextStatus !== "all"
                ? "border-indigo-500/50 bg-indigo-500/10"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 hover:border-indigo-500/30"
            }`}
          >
            <p className="text-[11px] text-[var(--text-muted)]">{tile.label}</p>
            <p className="mt-0.5 font-display text-xl font-bold">{tile.value}</p>
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search hooks, body, keywords..."
            className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
          />
        </div>

        <select
          value={origin}
          onChange={(e) => setOrigin(e.target.value)}
          className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 text-xs outline-none"
        >
          <option value="all">All Origins</option>
          <option value="agent">Agent-Generated</option>
          <option value="manual">Manual Studio</option>
        </select>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 text-xs outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="ready">Ready</option>
          <option value="scheduled">Scheduled</option>
          <option value="posted">Posted</option>
        </select>

        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 text-xs capitalize outline-none"
        >
          <option value="all">All Platforms</option>
          <option value="facebook">Facebook</option>
          <option value="instagram">Instagram</option>
          <option value="youtube">YouTube</option>
          <option value="linkedin">LinkedIn</option>
          <option value="x">X</option>
        </select>

        <button
          type="button"
          onClick={() => setFavoriteOnly((f) => !f)}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition ${
            favoriteOnly
              ? "border-amber-500/40 bg-amber-500/15 text-amber-400"
              : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)]"
          }`}
        >
          <Star className={`h-3.5 w-3.5 ${favoriteOnly ? "fill-amber-400" : ""}`} />
          Favorites
        </button>
      </div>

      {/* Vault Cards */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-64 animate-pulse rounded-2xl bg-[var(--bg-surface)]"
            />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-10 text-center">
          <p className="text-sm font-medium">No posts match your current filters</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Generate a post in Studio or run the Analysis Agent to populate your Vault.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {posts.map((post) => (
            <div
              key={post._id}
              className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm transition hover:border-indigo-500/30"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        post.origin === "agent"
                          ? "bg-violet-500/15 text-violet-400"
                          : "bg-indigo-500/15 text-indigo-400"
                      }`}
                    >
                      {post.origin}
                    </span>
                    <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium capitalize text-[var(--text-secondary)]">
                      {post.platform}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold capitalize ${
                        post.status === "posted"
                          ? "bg-emerald-500/15 text-emerald-500"
                          : post.status === "scheduled"
                            ? "bg-amber-500/15 text-amber-500"
                            : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      {post.status}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(post)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]"
                    aria-label="Toggle favorite"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        post.isFavorite
                          ? "fill-amber-400 text-amber-400"
                          : "text-[var(--text-muted)]"
                      }`}
                    />
                  </button>
                </div>

                {post.imageUrl ? (
                  <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                    <img
                      src={mediaUrl(post.imageUrl)}
                      alt="Generated visual"
                      className="h-44 w-full object-cover"
                    />
                  </div>
                ) : null}

                <div>
                  <p className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
                    {post.hookLine}
                  </p>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {post.postBody}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>Hook {post.analytics?.hookScore ?? 85}</span>
                  <span>·</span>
                  <span>Human {post.analytics?.humanFeelScore ?? 92}%</span>
                  <span>·</span>
                  <span>{post.analytics?.estimatedDwellSeconds ?? 25}s dwell</span>
                </div>

                {post.publishResults && Object.keys(post.publishResults).length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {(["facebook", "instagram", "youtube"] as const).map((plat) => {
                      const entry = post.publishResults?.[plat];
                      if (!entry) return null;
                      return (
                        <span
                          key={plat}
                          title={entry.error || entry.postUrl || entry.status}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            entry.status === "posted" || entry.status === "scheduled"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-rose-500/15 text-rose-400"
                          }`}
                        >
                          {plat === "facebook" ? "FB" : plat === "instagram" ? "IG" : "YT"}:{" "}
                          {entry.status}
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Copy Post"
                    onClick={() => handleCopy(post)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>

                  {post.imageUrl ? (
                    <a
                      href={mediaUrl(post.imageUrl)}
                      download={`postlok-${post._id}.png`}
                      title="Download PNG"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  ) : null}

                  <Link
                    href={`/studio?postId=${post._id}`}
                    title="Open in Studio"
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>

                  <button
                    type="button"
                    title="Delete"
                    onClick={() => handleDelete(post._id)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedPost(post)}
                    className="flex min-h-[40px] items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-primary)] hover:border-indigo-500/40"
                  >
                    <Columns2 className="h-3.5 w-3.5 text-indigo-400" />
                    {post.origin === "agent" ? "Compare" : "Inspect"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePublish(post._id)}
                    className="flex min-h-[40px] items-center gap-1 rounded-xl bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Send className="h-3 w-3" />
                    Publish
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <ComparisonModal
        post={selectedPost}
        onClose={() => setSelectedPost(null)}
        onPublish={handlePublish}
        onDelete={handleDelete}
      />
    </div>
  );
}
