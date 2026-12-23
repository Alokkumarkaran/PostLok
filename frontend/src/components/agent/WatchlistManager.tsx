"use client";

import React, { useState } from "react";
import {
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { PlatformPublishSelector } from "@frontend/components/shared/PlatformPublishSelector";
import {
  WATCHLIST_PLATFORMS,
  type PublishTargetPlatform,
  type WatchlistPlatform,
} from "@shared/constants";
import type { TrackedSourceDTO } from "@shared/types";

interface WatchlistManagerProps {
  sources: TrackedSourceDTO[];
  runningSourceId: string | null;
  onCreateSource: (payload: {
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
  }) => Promise<void>;
  onBulkCreateSources: (payload: {
    bulkUrls: string[];
    category?: string;
    autoRewrite: boolean;
    autoPublish: boolean;
    publishPlatforms?: PublishTargetPlatform[];
    minWorthinessScore: number;
  }) => Promise<void>;
  onUpdateSource: (id: string, patch: Partial<TrackedSourceDTO>) => Promise<void>;
  onDeleteSource: (id: string) => Promise<void>;
  onRunSource: (id: string) => Promise<void>;
}

export function WatchlistManager({
  sources,
  runningSourceId,
  onCreateSource,
  onBulkCreateSources,
  onUpdateSource,
  onDeleteSource,
  onRunSource,
}: WatchlistManagerProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [tab, setTab] = useState<"bulk" | "single">("bulk");

  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<WatchlistPlatform>("youtube");
  const [profileUrl, setProfileUrl] = useState("");
  const [handle, setHandle] = useState("");
  const [category, setCategory] = useState("Creator Growth");
  const [autoRewrite, setAutoRewrite] = useState(true);
  const [autoPublish, setAutoPublish] = useState(true);
  const [publishPlatforms, setPublishPlatforms] = useState<PublishTargetPlatform[]>([
    "facebook",
    "instagram",
    "youtube",
  ]);
  const [minScore, setMinScore] = useState(65);
  const [intervalHours, setIntervalHours] = useState(6);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (tab === "bulk") {
        const urls = bulkUrlsText
          .split(/\r?\n|,/)
          .map((u) => u.trim())
          .filter(Boolean);
        if (urls.length === 0) return;
        await onBulkCreateSources({
          bulkUrls: urls,
          category: category.trim() || "General",
          autoRewrite,
          autoPublish,
          publishPlatforms,
          minWorthinessScore: minScore,
        });
        setBulkUrlsText("");
      } else {
        if (!name.trim() || !profileUrl.trim()) return;
        await onCreateSource({
          name: name.trim(),
          platform,
          profileUrl: profileUrl.trim(),
          handle: handle.trim() || undefined,
          category: category.trim() || "General",
          autoRewrite,
          autoPublish,
          publishPlatforms,
          minWorthinessScore: minScore,
          checkIntervalHours: intervalHours,
        });
        setName("");
        setProfileUrl("");
        setHandle("");
      }
      setModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-semibold sm:text-base">
            Watchlist Sources ({sources.length})
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Free live sources supported: YouTube RSS, Bluesky API, Reddit JSON, Substack/RSS feeds, plus public social pages.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 px-3.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-indigo-500/40"
        >
          <Plus className="h-4 w-4 text-indigo-400" />
          Add 1 or More Sources
        </button>
      </div>

      {sources.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 p-6 text-center text-xs text-[var(--text-muted)]">
          No watchlist sources yet. Add 1 or more YouTube, Bluesky, Reddit, Substack/RSS, Facebook, X, or Instagram URLs to start free autonomous scanning.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {sources.map((src) => (
            <div
              key={src._id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-indigo-400">
                      {src.platform}
                    </span>
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {src.name}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                    @{src.handle} · {src.category}
                  </p>
                  <p className="mt-1 break-words text-[11px] text-[var(--text-secondary)]">
                    {src.lastStatus || "Pending first scan"} · {src.postsAnalyzedCount} analyzed
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    title={src.isActive ? "Pause source" : "Resume source"}
                    onClick={() =>
                      onUpdateSource(src._id, { isActive: !src.isActive })
                    }
                    className={`flex h-10 w-10 items-center justify-center rounded-lg border transition ${
                      src.isActive
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                    }`}
                  >
                    {src.isActive ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Scan this source now"
                    disabled={runningSourceId === src._id}
                    onClick={() => onRunSource(src._id)}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition hover:border-indigo-500/40 hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        runningSourceId === src._id ? "animate-spin text-indigo-400" : ""
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    title="Delete source"
                    onClick={() => onDeleteSource(src._id)}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-rose-400 transition hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={src.autoRewrite}
                      onChange={(e) =>
                        onUpdateSource(src._id, { autoRewrite: e.target.checked })
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <span className="text-[var(--text-secondary)]">Auto-Rewrite</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={src.autoPublish}
                      onChange={(e) =>
                        onUpdateSource(src._id, { autoPublish: e.target.checked })
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <span className="text-[var(--text-secondary)]">
                      Auto-Post (FB / IG / YT)
                    </span>
                  </label>
                </div>

                {src.autoPublish ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Source Targets:
                    </span>
                    <PlatformPublishSelector
                      selected={
                        src.publishPlatforms?.length
                          ? src.publishPlatforms
                          : ["facebook"]
                      }
                      onChange={(next) =>
                        onUpdateSource(src._id, { publishPlatforms: next })
                      }
                      compact
                    />
                  </div>
                ) : null}

                <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <span className="shrink-0">Min Score: {src.minWorthinessScore}</span>
                  <input
                    type="range"
                    min={30}
                    max={95}
                    step={5}
                    value={src.minWorthinessScore}
                    onChange={(e) =>
                      onUpdateSource(src._id, {
                        minWorthinessScore: Number(e.target.value),
                      })
                    }
                    className="w-full accent-indigo-600"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add 1 or More Sources Modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-4">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xl sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">
                Add Watchlist Source(s)
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-1">
              <button
                type="button"
                onClick={() => setTab("bulk")}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                  tab === "bulk"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                <Layers className="h-3.5 w-3.5 text-indigo-400" />
                Bulk Add (1 or More)
              </button>
              <button
                type="button"
                onClick={() => setTab("single")}
                className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
                  tab === "single"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                Single Source
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {tab === "bulk" ? (
                <div className="space-y-2">
                  <label className="block text-xs text-[var(--text-secondary)]">
                    Paste 1 or more public URLs (one per line — platform auto-detected)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "+ YouTube (Ali Abdaal)", url: "https://www.youtube.com/@AliAbdaal" },
                      { label: "+ Bluesky (Karpathy)", url: "https://bsky.app/profile/karpathy.bsky.social" },
                      { label: "+ Reddit (r/Entrepreneur)", url: "https://www.reddit.com/r/Entrepreneur" },
                    ].map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() =>
                          setBulkUrlsText((prev) =>
                            prev.includes(preset.url)
                              ? prev
                              : prev.trim()
                                ? `${prev.trim()}\n${preset.url}`
                                : preset.url
                          )
                        }
                        className="min-h-[34px] rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 text-[11px] font-medium text-indigo-400 transition hover:bg-indigo-500/20"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    required
                    rows={5}
                    value={bulkUrlsText}
                    onChange={(e) => setBulkUrlsText(e.target.value)}
                    placeholder={`https://www.youtube.com/@AliAbdaal\nhttps://bsky.app/profile/karpathy.bsky.social\nhttps://www.reddit.com/r/Entrepreneur`}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3 text-xs leading-relaxed outline-none focus:border-indigo-500"
                  />
                  <p className="text-[11px] text-[var(--text-muted)]">
                    100% Free live feeds: YouTube channels, Bluesky profiles, Reddit communities, Substack/RSS feeds.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Display Name
                      </label>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Ali Abdaal"
                        className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Platform
                      </label>
                      <select
                        value={platform}
                        onChange={(e) =>
                          setPlatform(e.target.value as WatchlistPlatform)
                        }
                        className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm capitalize outline-none focus:border-indigo-500"
                      >
                        {WATCHLIST_PLATFORMS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Public Profile / Channel / Feed URL
                    </label>
                    <input
                      required
                      value={profileUrl}
                      onChange={(e) => setProfileUrl(e.target.value)}
                      placeholder="https://www.youtube.com/@handle or https://bsky.app/profile/..."
                      className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Handle (optional)
                      </label>
                      <input
                        value={handle}
                        onChange={(e) => setHandle(e.target.value)}
                        placeholder="@handle"
                        className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Check Interval (Hours)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={168}
                        value={intervalHours}
                        onChange={(e) => setIntervalHours(Number(e.target.value))}
                        className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Niche / Category
                  </label>
                  <input
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Creator Growth, AI, Business"
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Min Worthiness Score: {minScore}
                  </label>
                  <input
                    type="range"
                    min={30}
                    max={95}
                    step={5}
                    value={minScore}
                    onChange={(e) => setMinScore(Number(e.target.value))}
                    className="mt-3 w-full accent-indigo-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={autoRewrite}
                    onChange={(e) => setAutoRewrite(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  Auto-Rewrite top posts
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={autoPublish}
                    onChange={(e) => setAutoPublish(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  Auto-Post directly to selected platforms
                </label>
              </div>

              {autoPublish ? (
                <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                    Target Publish Platforms
                  </span>
                  <PlatformPublishSelector
                    selected={publishPlatforms}
                    onChange={setPublishPlatforms}
                    compact
                  />
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {submitting
                    ? "Saving..."
                    : tab === "bulk"
                      ? "Add All Sources"
                      : "Save Source"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
