"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Clock,
  ExternalLink,
  Flame,
  FlaskConical,
  Globe2,
  Loader2,
  MapPin,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Video,
} from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useToast } from "@frontend/components/layout/ToastProvider";
import { apiFetch } from "@frontend/lib/apiClient";
import type {
  AiTrendPickDTO,
  AiTrendPickResponseDTO,
  IndiaTrendItemDTO,
  IndiaTrendsResponseDTO,
  LocalTrendItemDTO,
  LocalTrendOriginType,
  LocalTrendsResponseDTO,
} from "@shared/types";

const PRESET_AREAS = ["Bihar", "Patna", "Gaya", "Noida", "Delhi"] as const;
const TOPIC_SUGGESTIONS = ["jobs", "infrastructure", "weather", "tech", "education"] as const;
const BOOKMARK_STORAGE_KEY = "postlok_bookmarked_trends_v1";
const STUDIO_PREFILL_STORAGE_KEY = "postlok_studio_prefill";

type ViewMode = "local" | "india";
type ActiveTab = "feed" | "bookmarks";
type TimeWindow = "1h" | "1d" | "7d";
type TrendLang = "en" | "hi";

interface DiagnosticStatus {
  ok: boolean;
  area: string;
  count: number;
  cached: boolean;
  latencyMs: number;
  warnings: string[];
  sampleHeadline?: string;
}

export interface StudioTrendPrefill {
  headline: string;
  source: string;
  url: string;
  area: string;
  lang: TrendLang;
  hook?: string;
  shortCaption?: string;
  videoAngle?: string;
  contextNotes?: string;
}

function formatRelativeTime(isoOrDate: string): string {
  const ts = Date.parse(isoOrDate);
  if (Number.isNaN(ts)) return "Recent";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString();
}

function originBadgeLabel(origin: LocalTrendOriginType): string {
  switch (origin) {
    case "google-search":
      return "News Search";
    case "google-geo":
      return "Geo Feed";
    case "reddit":
      return "Reddit RSS";
    case "google-trends":
      return "Google Trends";
  }
}

function originBadgeClass(origin: LocalTrendOriginType): string {
  switch (origin) {
    case "google-search":
      return "border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-300";
    case "google-geo":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "reddit":
      return "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300";
    case "google-trends":
      return "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300";
  }
}

function indiaItemToLocalTrend(item: IndiaTrendItemDTO): LocalTrendItemDTO {
  const leadNews = item.newsItems[0];
  return {
    id: item.id,
    headline: leadNews
      ? `${item.keyword} — ${leadNews.title}`
      : item.keyword,
    source: leadNews?.source || "Google Trends India",
    publishedAt: item.publishedAt,
    url: leadNews?.url || item.link,
    originType: "google-trends",
    approxTraffic: item.approxTraffic,
  };
}

export default function LocalTrendsPage() {
  const router = useRouter();
  const { toast } = useToast();

  // Filter controls
  const [viewMode, setViewMode] = useState<ViewMode>("local");
  const [activeTab, setActiveTab] = useState<ActiveTab>("feed");
  const [area, setArea] = useState("Bihar");
  const [areaDraft, setAreaDraft] = useState("Bihar");
  const [lang, setLang] = useState<TrendLang>("en");
  const [windowVal, setWindowVal] = useState<TimeWindow>("1d");
  const [topic, setTopic] = useState("");
  const [topicDraft, setTopicDraft] = useState("");
  const [subreddit, setSubreddit] = useState("");
  const [subredditDraft, setSubredditDraft] = useState("");

  // Feed data
  const [localItems, setLocalItems] = useState<LocalTrendItemDTO[]>([]);
  const [indiaItems, setIndiaItems] = useState<IndiaTrendItemDTO[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [cached, setCached] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [isLoadingFeed, setIsLoadingFeed] = useState(false);

  // AI Picks
  const [aiPicks, setAiPicks] = useState<AiTrendPickDTO[]>([]);
  const [aiModelUsed, setAiModelUsed] = useState<string | null>(null);
  const [isPickingAi, setIsPickingAi] = useState(false);

  // Bookmarks (localStorage)
  const [bookmarks, setBookmarks] = useState<LocalTrendItemDTO[]>([]);

  // Verification quick-test state
  const [isTestingFeed, setIsTestingFeed] = useState(false);
  const [diagnostic, setDiagnostic] = useState<DiagnosticStatus | null>(null);

  // Load saved bookmarks safely on mount without triggering hydration mismatch
  useEffect(() => {
    let active = true;
    const loadBookmarks = async () => {
      await Promise.resolve();
      if (!active || typeof window === "undefined") return;
      try {
        const raw = window.localStorage.getItem(BOOKMARK_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setBookmarks(
            parsed.filter(
              (x): x is LocalTrendItemDTO =>
                Boolean(x) &&
                typeof x === "object" &&
                typeof (x as LocalTrendItemDTO).id === "string" &&
                typeof (x as LocalTrendItemDTO).headline === "string",
            ),
          );
        }
      } catch {
        // Ignore corrupt localStorage payload
      }
    };
    void loadBookmarks();
    return () => {
      active = false;
    };
  }, []);

  const persistBookmarks = useCallback((next: LocalTrendItemDTO[]) => {
    setBookmarks(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(BOOKMARK_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  const bookmarkIds = useMemo(
    () => new Set(bookmarks.map((item) => item.id)),
    [bookmarks],
  );

  const toggleBookmark = useCallback(
    (item: LocalTrendItemDTO) => {
      const exists = bookmarkIds.has(item.id);
      const next = exists
        ? bookmarks.filter((b) => b.id !== item.id)
        : [item, ...bookmarks];
      persistBookmarks(next);
      toast({
        title: exists ? "Removed bookmark" : "Saved for later",
        description: exists
          ? "Removed from Saved Trends."
          : "Queued in Saved Bookmarks tab.",
        kind: "info",
      });
    },
    [bookmarkIds, bookmarks, persistBookmarks, toast],
  );

  const fetchLocal = useCallback(
    async (opts?: {
      area?: string;
      lang?: TrendLang;
      window?: TimeWindow;
      topic?: string;
      subreddit?: string;
      forceRefresh?: boolean;
    }) => {
      const targetArea = (opts?.area ?? area).trim() || "Bihar";
      const targetLang = opts?.lang ?? lang;
      const targetWindow = opts?.window ?? windowVal;
      const targetTopic = (opts?.topic ?? topic).trim();
      const targetSubreddit = (opts?.subreddit ?? subreddit).trim();

      setIsLoadingFeed(true);
      try {
        const params = new URLSearchParams({
          area: targetArea,
          lang: targetLang,
          window: targetWindow,
        });
        if (targetTopic) params.set("topic", targetTopic);
        if (targetSubreddit) params.set("subreddit", targetSubreddit);
        if (opts?.forceRefresh) params.set("refresh", "1");

        const res = await apiFetch(`/api/trends/local?${params.toString()}`);
        const data = (await res.json()) as LocalTrendsResponseDTO & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Could not load local trends.");
        }

        setLocalItems(data.items || []);
        setWarnings(data.warnings || []);
        setCached(Boolean(data.cached));
        setFetchedAt(data.fetchedAt || null);
        setAiPicks([]);

        if (data.warnings?.length) {
          toast({
            title: "Partial RSS feed warning",
            description: data.warnings[0],
            kind: "info",
          });
        }
      } catch (err) {
        toast({
          title: "Trends fetch failed",
          description:
            err instanceof Error ? err.message : "Could not load RSS trends",
          kind: "error",
        });
      } finally {
        setIsLoadingFeed(false);
      }
    },
    [area, lang, subreddit, toast, topic, windowVal],
  );

  const fetchIndia = useCallback(
    async (forceRefresh = false) => {
      setIsLoadingFeed(true);
      try {
        const query = forceRefresh ? "?refresh=1" : "";
        const res = await apiFetch(`/api/trends/india${query}`);
        const data = (await res.json()) as IndiaTrendsResponseDTO & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Could not load Google Trends India.");
        }

        setIndiaItems(data.items || []);
        setWarnings(data.warnings || []);
        setCached(Boolean(data.cached));
        setFetchedAt(data.fetchedAt || null);
        setAiPicks([]);

        if (data.warnings?.length) {
          toast({
            title: "Google Trends notice",
            description: data.warnings[0],
            kind: "info",
          });
        }
      } catch (err) {
        toast({
          title: "India Trends failed",
          description:
            err instanceof Error
              ? err.message
              : "Could not load India Trends RSS",
          kind: "error",
        });
      } finally {
        setIsLoadingFeed(false);
      }
    },
    [toast],
  );

  // Initial load on mount
  useEffect(() => {
    void fetchLocal({ area: "Bihar", lang: "en", window: "1d" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleApplyFilters = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const nextArea = areaDraft.trim() || "Bihar";
    const nextTopic = topicDraft.trim();
    const nextSubreddit = subredditDraft.trim().replace(/^\/?r\//i, "");
    setArea(nextArea);
    setTopic(nextTopic);
    setSubreddit(nextSubreddit);
    setViewMode("local");
    setActiveTab("feed");
    void fetchLocal({
      area: nextArea,
      lang,
      window: windowVal,
      topic: nextTopic,
      subreddit: nextSubreddit,
    });
  };

  const handleSelectPresetArea = (preset: string) => {
    setViewMode("local");
    setActiveTab("feed");
    setArea(preset);
    setAreaDraft(preset);
    void fetchLocal({
      area: preset,
      lang,
      window: windowVal,
      topic: topicDraft.trim(),
      subreddit: subredditDraft.trim().replace(/^\/?r\//i, ""),
    });
  };

  const handleSelectIndiaTrending = () => {
    setViewMode("india");
    setActiveTab("feed");
    void fetchIndia(false);
  };

  const handleLangChange = (nextLang: TrendLang) => {
    setLang(nextLang);
    if (viewMode === "local") {
      void fetchLocal({
        area: areaDraft.trim() || area,
        lang: nextLang,
        window: windowVal,
        topic: topicDraft.trim(),
        subreddit: subredditDraft.trim().replace(/^\/?r\//i, ""),
      });
    }
  };

  const handleWindowChange = (nextWindow: TimeWindow) => {
    setWindowVal(nextWindow);
    if (viewMode === "local") {
      void fetchLocal({
        area: areaDraft.trim() || area,
        lang,
        window: nextWindow,
        topic: topicDraft.trim(),
        subreddit: subredditDraft.trim().replace(/^\/?r\//i, ""),
      });
    }
  };

  const handleRefreshFeed = () => {
    if (viewMode === "india") {
      void fetchIndia(true);
    } else {
      void fetchLocal({
        area: areaDraft.trim() || area,
        lang,
        window: windowVal,
        topic: topicDraft.trim(),
        subreddit: subredditDraft.trim().replace(/^\/?r\//i, ""),
        forceRefresh: true,
      });
    }
  };

  const handleAiPickTop3 = async () => {
    const candidateItems: LocalTrendItemDTO[] =
      activeTab === "bookmarks"
        ? bookmarks
        : viewMode === "india"
          ? indiaItems.map(indiaItemToLocalTrend)
          : localItems;

    if (candidateItems.length === 0) {
      toast({
        title: "No trends loaded yet",
        description: "Load local or India trends first so Gemini can rank them.",
        kind: "error",
      });
      return;
    }

    setIsPickingAi(true);
    try {
      const res = await apiFetch("/api/trends/ai-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: viewMode === "india" ? "India" : area,
          lang,
          items: candidateItems.slice(0, 15).map((item) => ({
            id: item.id,
            headline: item.headline,
            source: item.source,
            url: item.url,
          })),
        }),
      });
      const data = (await res.json()) as AiTrendPickResponseDTO & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "AI pick failed.");
      }

      setAiPicks(data.picks || []);
      setAiModelUsed(data.modelUsed || null);
      toast({
        title: `AI picked Top ${data.picks?.length || 0} viral angles`,
        description: data.modelUsed
          ? `Ranked with ${data.modelUsed} using compact JSON.`
          : "Ready to turn into reels or posts.",
        kind: "success",
      });
    } catch (err) {
      toast({
        title: "AI ranking failed",
        description:
          err instanceof Error ? err.message : "Could not rank topics",
        kind: "error",
      });
    } finally {
      setIsPickingAi(false);
    }
  };

  const handleSendToStudio = (prefill: StudioTrendPrefill) => {
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(
          STUDIO_PREFILL_STORAGE_KEY,
          JSON.stringify(prefill),
        );
      } catch {
        // Fallback: query params still trigger /studio cleanly
      }
    }
    router.push("/studio?fromTrend=1");
  };

  const handleRunTestCheck = async () => {
    setIsTestingFeed(true);
    const started = performance.now();
    try {
      const res = await apiFetch(
        "/api/trends/local?area=Bihar&lang=en&window=1d&refresh=1",
      );
      const elapsed = Math.round(performance.now() - started);
      const data = (await res.json()) as LocalTrendsResponseDTO & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setDiagnostic({
        ok: (data.items?.length || 0) > 0,
        area: data.area,
        count: data.items?.length || 0,
        cached: Boolean(data.cached),
        latencyMs: elapsed,
        warnings: data.warnings || [],
        sampleHeadline: data.items?.[0]?.headline,
      });
      toast({
        title: `Live RSS Check: ${data.items?.length || 0} Bihar stories`,
        description: `Completed in ${elapsed}ms with ${data.warnings?.length || 0} warning(s).`,
        kind: (data.items?.length || 0) > 0 ? "success" : "info",
      });
    } catch (err) {
      const elapsed = Math.round(performance.now() - started);
      const msg = err instanceof Error ? err.message : "Endpoint check failed";
      setDiagnostic({
        ok: false,
        area: "Bihar",
        count: 0,
        cached: false,
        latencyMs: elapsed,
        warnings: [msg],
      });
      toast({
        title: "Feed verification failed",
        description: msg,
        kind: "error",
      });
    } finally {
      setIsTestingFeed(false);
    }
  };

  const visibleCount =
    activeTab === "bookmarks"
      ? bookmarks.length
      : viewMode === "india"
        ? indiaItems.length
        : localItems.length;

  return (
    <div className="space-y-6 pb-8">
      {/* Hero Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-300">
              <Radar className="h-3.5 w-3.5" />
              Local Trends Radar
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              ₹0 Free RSS Engine
            </span>
            <ActiveCollectionBadge />
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">
            Hyperlocal & India Real-Time Buzz
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--text-muted)]">
            Discover fresh city, state, Reddit, and Google Trends India stories for free, let Gemini
            triage the top 3 viral angles in compact JSON, and launch straight into Content Studio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isTestingFeed}
            onClick={handleRunTestCheck}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] shadow-sm transition hover:border-teal-500/45 disabled:opacity-60"
          >
            {isTestingFeed ? (
              <Loader2 className="h-4 w-4 animate-spin text-teal-500" />
            ) : (
              <FlaskConical className="h-4 w-4 text-teal-500" />
            )}
            Test Feed (Bihar)
          </button>

          <button
            type="button"
            disabled={isLoadingFeed}
            onClick={handleRefreshFeed}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] shadow-sm transition hover:border-teal-500/45 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 text-teal-500 ${isLoadingFeed ? "animate-spin" : ""}`}
            />
            Refresh
          </button>

          <button
            type="button"
            disabled={isPickingAi || isLoadingFeed}
            onClick={handleAiPickTop3}
            className="flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 to-amber-600 px-4 text-xs font-semibold text-white shadow-sm shadow-teal-500/20 transition hover:brightness-110 disabled:opacity-60"
          >
            {isPickingAi ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            AI Pick Top 3 Viral Topics
          </button>
        </div>
      </div>

      {/* Diagnostic banner after clicking Test Feed */}
      {diagnostic ? (
        <div
          className={`flex flex-col gap-1.5 rounded-2xl border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
            diagnostic.ok
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200"
              : "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200"
          }`}
        >
          <div className="space-y-0.5">
            <p className="font-semibold">
              {diagnostic.ok ? "Verification Passed" : "Verification Issue"} —{" "}
              <code className="rounded bg-black/10 px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/10">
                /api/trends/local?area={diagnostic.area}&amp;lang=en&amp;window=1d
              </code>
            </p>
            {diagnostic.sampleHeadline ? (
              <p className="truncate opacity-90">
                Top headline: {diagnostic.sampleHeadline}
              </p>
            ) : diagnostic.warnings[0] ? (
              <p className="opacity-90">{diagnostic.warnings[0]}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
            <span>{diagnostic.count} headlines</span>
            <span>·</span>
            <span>{diagnostic.latencyMs}ms</span>
            <button
              type="button"
              onClick={() => setDiagnostic(null)}
              className="ml-2 rounded-lg border border-current/25 px-2 py-0.5 hover:bg-black/10"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {/* Filter Control Bar */}
      <form
        onSubmit={handleApplyFilters}
        className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-4 shadow-[0_6px_28px_-14px_rgba(0,0,0,0.35)] sm:p-5"
      >
        {/* Preset Area Chips + India Trending Chip */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <MapPin className="h-3.5 w-3.5 text-teal-500" />
            Quick Areas:
          </span>
          {PRESET_AREAS.map((preset) => {
            const active =
              viewMode === "local" &&
              area.toLowerCase() === preset.toLowerCase();
            return (
              <button
                key={preset}
                type="button"
                onClick={() => handleSelectPresetArea(preset)}
                className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition ${
                  active
                    ? "border-teal-500 bg-teal-500/15 text-teal-600 dark:text-teal-300"
                    : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-teal-500/40 hover:text-[var(--text-primary)]"
                }`}
              >
                {preset}
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleSelectIndiaTrending}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition ${
              viewMode === "india"
                ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-amber-500/40 hover:text-[var(--text-primary)]"
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            India Trending
          </button>
        </div>

        {/* Inputs Row */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-12">
          {/* City / State */}
          <div className="xl:col-span-3">
            <label
              htmlFor="trends-area"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              City or State
            </label>
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                id="trends-area"
                type="text"
                value={areaDraft}
                onChange={(e) => setAreaDraft(e.target.value)}
                placeholder="e.g., Bihar, Patna, Noida"
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none transition focus:border-teal-500"
              />
            </div>
          </div>

          {/* Optional Topic */}
          <div className="xl:col-span-3">
            <label
              htmlFor="trends-topic"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              Topic Filter (Optional)
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                id="trends-topic"
                type="text"
                value={topicDraft}
                onChange={(e) => setTopicDraft(e.target.value)}
                placeholder="jobs, infrastructure, weather..."
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none transition focus:border-teal-500"
              />
            </div>
          </div>

          {/* Optional Subreddit */}
          <div className="xl:col-span-2">
            <label
              htmlFor="trends-subreddit"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              Subreddit (Optional)
            </label>
            <input
              id="trends-subreddit"
              type="text"
              value={subredditDraft}
              onChange={(e) => setSubredditDraft(e.target.value)}
              placeholder="e.g., bihar, noida"
              className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] outline-none transition focus:border-teal-500"
            />
          </div>

          {/* Language Toggle */}
          <div className="xl:col-span-2">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Language
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
              <button
                type="button"
                onClick={() => handleLangChange("en")}
                className={`min-h-[32px] rounded-lg text-xs font-semibold transition ${
                  lang === "en"
                    ? "bg-teal-600 text-white shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => handleLangChange("hi")}
                className={`min-h-[32px] rounded-lg text-xs font-semibold transition ${
                  lang === "hi"
                    ? "bg-teal-600 text-white shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Hindi (हिन्दी)
              </button>
            </div>
          </div>

          {/* Time Window + Apply */}
          <div className="xl:col-span-2">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Window
            </span>
            <div className="flex gap-1.5">
              <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
                {(
                  [
                    { id: "1h", label: "1h" },
                    { id: "1d", label: "24h" },
                    { id: "7d", label: "7d" },
                  ] as const
                ).map((win) => (
                  <button
                    key={win.id}
                    type="button"
                    onClick={() => handleWindowChange(win.id)}
                    className={`min-h-[32px] rounded-lg text-xs font-semibold transition ${
                      windowVal === win.id
                        ? "bg-amber-600 text-white shadow-sm"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {win.label}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={isLoadingFeed}
                className="min-h-[42px] shrink-0 rounded-xl bg-teal-600 px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-500 disabled:opacity-60"
              >
                Scan
              </button>
            </div>
          </div>
        </div>

        {/* Topic Quick Chips */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[var(--text-muted)]">Quick topics:</span>
          {TOPIC_SUGGESTIONS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                const next = topicDraft === item ? "" : item;
                setTopicDraft(next);
                setTopic(next);
                setViewMode("local");
                void fetchLocal({
                  area: areaDraft.trim() || area,
                  lang,
                  window: windowVal,
                  topic: next,
                  subreddit: subredditDraft.trim().replace(/^\/?r\//i, ""),
                });
              }}
              className={`rounded-lg border px-2 py-0.5 font-medium transition ${
                topicDraft === item
                  ? "border-teal-500/45 bg-teal-500/15 text-teal-600 dark:text-teal-300"
                  : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              #{item}
            </button>
          ))}
        </div>
      </form>

      {/* Non-blocking Partial RSS Warnings */}
      {warnings.length > 0 ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <div className="space-y-0.5">
            <p className="font-semibold">Some RSS sources reported a warning:</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {warnings.map((w, idx) => (
                <li key={`${idx}-${w}`}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {/* AI Top 3 Viral Spotlight */}
      {aiPicks.length > 0 ? (
        <section className="space-y-3 rounded-2xl border border-teal-500/30 bg-gradient-to-br from-teal-500/10 via-[var(--bg-surface)] to-amber-500/10 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-amber-500" />
              <h2 className="font-display text-base font-bold sm:text-lg">
                AI Top {aiPicks.length} Viral Topics
              </h2>
              {aiModelUsed ? (
                <span className="rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-600 dark:text-teal-300">
                  {aiModelUsed} · JSON Compact
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setAiPicks([])}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Hide Picks
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            {aiPicks.map((pick) => (
              <div
                key={`${pick.rank}-${pick.headline}`}
                className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-4 shadow-sm"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      #{pick.rank} Viral Pick
                    </span>
                    <span className="font-mono text-xs font-bold text-teal-600 dark:text-teal-300">
                      {pick.viralScore}/100
                    </span>
                  </div>

                  <h3 className="text-sm font-bold leading-snug text-[var(--text-primary)]">
                    {pick.headline}
                  </h3>

                  <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 p-3 text-xs">
                    <p>
                      <span className="font-semibold text-amber-600 dark:text-amber-300">
                        Hook:{" "}
                      </span>
                      <span className="text-[var(--text-primary)]">{pick.hook}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-teal-600 dark:text-teal-300">
                        Caption:{" "}
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {pick.shortCaption}
                      </span>
                    </p>
                    <p>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-300">
                        Video Angle:{" "}
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {pick.videoAngle}
                      </span>
                    </p>
                    {pick.whyNow ? (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Why now: {pick.whyNow}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleSendToStudio({
                        headline: pick.headline,
                        source: pick.source || (viewMode === "india" ? "Google Trends India" : area),
                        url: pick.url || "",
                        area: viewMode === "india" ? "India" : area,
                        lang,
                        hook: pick.hook,
                        shortCaption: pick.shortCaption,
                        videoAngle: pick.videoAngle,
                      })
                    }
                    className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white transition hover:bg-teal-500"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Create Post / Video
                  </button>
                  {pick.url ? (
                    <a
                      href={pick.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Read Source"
                      className="flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] transition hover:border-teal-500/45 hover:text-[var(--text-primary)]"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Tabs + Feed Meta */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          <button
            type="button"
            onClick={() => setActiveTab("feed")}
            className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition ${
              activeTab === "feed"
                ? "bg-teal-600 text-white shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {viewMode === "india"
              ? `India Trending (${indiaItems.length})`
              : `${area} Feed (${localItems.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("bookmarks")}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition ${
              activeTab === "bookmarks"
                ? "bg-amber-600 text-white shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <BookmarkCheck className="h-3.5 w-3.5" />
            Saved Bookmarks ({bookmarks.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          {activeTab === "feed" && fetchedAt ? (
            <>
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  cached
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {cached ? "10m Cache Hit" : "Live RSS"}
              </span>
              <span>Updated {formatRelativeTime(fetchedAt)}</span>
            </>
          ) : null}
          {activeTab === "bookmarks" && bookmarks.length > 0 ? (
            <button
              type="button"
              onClick={() => persistBookmarks([])}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] font-semibold text-rose-500 transition hover:bg-rose-500/10"
            >
              <Trash2 className="h-3 w-3" />
              Clear Saved
            </button>
          ) : null}
        </div>
      </div>

      {/* Feed Content */}
      {isLoadingFeed && activeTab === "feed" ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/75 p-4"
            />
          ))}
        </div>
      ) : visibleCount === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 px-6 py-12 text-center">
          <Globe2 className="mx-auto h-8 w-8 text-teal-500/80" />
          <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
            {activeTab === "bookmarks"
              ? "No saved trends yet"
              : "No headlines matched these filters"}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {activeTab === "bookmarks"
              ? "Bookmark interesting local stories from the feed to queue them here."
              : "Try switching the time window to 7d, clearing the topic keyword, or choosing a preset city."}
          </p>
        </div>
      ) : activeTab === "feed" && viewMode === "india" ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {indiaItems.map((item) => {
            const asLocal = indiaItemToLocalTrend(item);
            const saved = bookmarkIds.has(asLocal.id);
            return (
              <article
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-4 shadow-[0_2px_14px_-8px_rgba(0,0,0,0.35)] transition hover:-translate-y-0.5 hover:border-teal-500/35"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                        <TrendingUp className="h-3 w-3" />
                        Google Trends IN
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        <Flame className="h-3 w-3" />
                        {item.approxTraffic}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleBookmark(asLocal)}
                      aria-label={saved ? "Remove bookmark" : "Bookmark trend"}
                      className={`rounded-lg p-1.5 transition ${
                        saved
                          ? "text-amber-500 hover:bg-amber-500/10"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {saved ? (
                        <BookmarkCheck className="h-4 w-4" />
                      ) : (
                        <Bookmark className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <div>
                    <h3 className="text-base font-bold leading-snug text-[var(--text-primary)]">
                      {item.keyword}
                    </h3>
                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      <Clock className="h-3 w-3" />
                      {formatRelativeTime(item.publishedAt)}
                    </p>
                  </div>

                  {item.newsItems.length > 0 ? (
                    <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2.5">
                      {item.newsItems.slice(0, 2).map((news, idx) => (
                        <a
                          key={`${item.id}-news-${idx}`}
                          href={news.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-start justify-between gap-2 text-xs text-[var(--text-secondary)] hover:text-teal-500"
                        >
                          <span className="line-clamp-2">
                            <strong className="font-semibold text-[var(--text-primary)]">
                              {news.source}:
                            </strong>{" "}
                            {news.title}
                          </span>
                          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60 group-hover:opacity-100" />
                        </a>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleSendToStudio({
                        headline: asLocal.headline,
                        source: asLocal.source,
                        url: asLocal.url,
                        area: "India",
                        lang,
                        contextNotes: `Google Trends India Search Volume: ${item.approxTraffic}`,
                      })
                    }
                    className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-500"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Create Post / Video
                  </button>
                  <a
                    href={asLocal.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Read Source"
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] transition hover:border-teal-500/45 hover:text-[var(--text-primary)]"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {(activeTab === "bookmarks" ? bookmarks : localItems).map((item) => {
            const saved = bookmarkIds.has(item.id);
            return (
              <article
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-4 shadow-[0_2px_14px_-8px_rgba(0,0,0,0.35)] transition hover:-translate-y-0.5 hover:border-teal-500/35"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${originBadgeClass(item.originType)}`}
                      >
                        {item.source || originBadgeLabel(item.originType)}
                      </span>
                      <span className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                        {originBadgeLabel(item.originType)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleBookmark(item)}
                      aria-label={saved ? "Remove bookmark" : "Bookmark trend"}
                      className={`rounded-lg p-1.5 transition ${
                        saved
                          ? "text-amber-500 hover:bg-amber-500/10"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {saved ? (
                        <BookmarkCheck className="h-4 w-4" />
                      ) : (
                        <Bookmark className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <h3 className="text-sm font-bold leading-snug text-[var(--text-primary)] sm:text-[15px]">
                    {item.headline}
                  </h3>

                  <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatRelativeTime(item.publishedAt)}
                    </span>
                    {item.approxTraffic ? (
                      <span className="font-mono font-semibold text-amber-500">
                        {item.approxTraffic}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleSendToStudio({
                        headline: item.headline,
                        source: item.source,
                        url: item.url,
                        area,
                        lang,
                      })
                    }
                    className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-500"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Create Post / Video
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Read Source"
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] transition hover:border-teal-500/45 hover:text-[var(--text-primary)]"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
