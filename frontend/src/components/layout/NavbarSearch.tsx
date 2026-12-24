"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive,
  ArrowRight,
  BarChart3,
  Bot,
  FileText,
  Layers,
  LayoutDashboard,
  Loader2,
  Mic2,
  Radar,
  Search,
  Settings,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { apiFetch } from "@frontend/lib/apiClient";
import type { GeneratedPostDTO } from "@shared/types";

interface QuickRoute {
  href: string;
  label: string;
  subtitle: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}

const QUICK_ROUTES: QuickRoute[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    subtitle: "Live overview & collection KPIs",
    keywords: "home overview stats kpi",
    icon: LayoutDashboard,
  },
  {
    href: "/studio",
    label: "Content Studio",
    subtitle: "Write posts & render 9:16 Reels",
    keywords: "write create generate reel video ai",
    icon: Sparkles,
  },
  {
    href: "/upload",
    label: "Upload Lab",
    subtitle: "Upload image or video for AI copy",
    keywords: "media video image draft optimizer",
    icon: Upload,
  },
  {
    href: "/agent",
    label: "Automation Hub",
    subtitle: "Watchlist, Auto-Pilot & run logs",
    keywords: "autopilot agent cron scraper sources",
    icon: Bot,
  },
  {
    href: "/trends",
    label: "Local Trends Radar",
    subtitle: "Real-time city buzz & India Trending RSS",
    keywords: "trends local news rss bihar patna noida delhi india viral",
    icon: Radar,
  },
  {
    href: "/analytics",
    label: "Analytics",
    subtitle: "Hook scores, dwell & graphs",
    keywords: "charts graphs performance metrics",
    icon: BarChart3,
  },
  {
    href: "/vault",
    label: "Content Vault",
    subtitle: "All drafts, ready & published posts",
    keywords: "queue library saved posts schedule",
    icon: Archive,
  },
  {
    href: "/collections",
    label: "Account Collections",
    subtitle: "Manage FB, IG & YouTube accounts",
    keywords: "brands facebook instagram youtube tokens",
    icon: Layers,
  },
  {
    href: "/voices",
    label: "Brand Voices",
    subtitle: "Personas, tones & banned words",
    keywords: "persona style guidelines tone",
    icon: Mic2,
  },
  {
    href: "/settings",
    label: "Settings & Health",
    subtitle: "API diagnostics & password",
    keywords: "integrations mongodb gemini cloudflare password",
    icon: Settings,
  },
];

interface SearchResultEntry {
  id: string;
  kind: "route" | "collection" | "post";
  title: string;
  subtitle: string;
  badge?: string;
  color?: string;
  onSelect: () => void;
  icon?: React.ComponentType<{ className?: string }>;
}

export function NavbarSearch() {
  const router = useRouter();
  const { collections, activeCollection, switchCollection } = useCollections();

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [mobileModalOpen, setMobileModalOpen] = useState(false);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postResults, setPostResults] = useState<GeneratedPostDTO[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  // Keyboard shortcut: Ctrl+K / Cmd+K focuses search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileModalOpen(true);
          setTimeout(() => mobileInputRef.current?.focus(), 60);
        } else {
          setOpen(true);
          inputRef.current?.focus();
        }
      } else if (e.key === "Escape") {
        setOpen(false);
        setMobileModalOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Outside click dismiss for desktop dropdown
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  // Debounced live Vault search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setPostResults([]);
      setLoadingPosts(false);
      return;
    }

    let cancelled = false;
    setLoadingPosts(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/vault?q=${encodeURIComponent(trimmed)}&limit=5`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { posts?: GeneratedPostDTO[] };
        if (!cancelled && Array.isArray(data.posts)) {
          setPostResults(data.posts);
        }
      } catch {
        // ignore transient search errors
      } finally {
        if (!cancelled) setLoadingPosts(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, activeCollection?._id]);

  const results = useMemo<SearchResultEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const entries: SearchResultEntry[] = [];

    const closeAll = () => {
      setOpen(false);
      setMobileModalOpen(false);
      setQuery("");
    };

    const matchedRoutes = q
      ? QUICK_ROUTES.filter(
          (r) =>
            r.label.toLowerCase().includes(q) ||
            r.subtitle.toLowerCase().includes(q) ||
            r.keywords.includes(q)
        )
      : QUICK_ROUTES.slice(0, 5);

    for (const r of matchedRoutes.slice(0, 4)) {
      entries.push({
        id: `route:${r.href}`,
        kind: "route",
        title: r.label,
        subtitle: r.subtitle,
        badge: "Page",
        icon: r.icon,
        onSelect: () => {
          closeAll();
          router.push(r.href);
        },
      });
    }

    if (q) {
      const matchedCols = collections.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.handle || "").toLowerCase().includes(q)
      );
      for (const col of matchedCols.slice(0, 3)) {
        entries.push({
          id: `col:${col._id}`,
          kind: "collection",
          title: col.name,
          subtitle:
            col._id === activeCollection?._id
              ? "Active collection"
              : "Switch to this account collection",
          badge: "Account",
          color: col.color || "#14b8a6",
          onSelect: () => {
            switchCollection(col._id);
            closeAll();
          },
        });
      }

      for (const post of postResults) {
        entries.push({
          id: `post:${post._id}`,
          kind: "post",
          title: post.hookLine || "Untitled post",
          subtitle: `${post.platform} · ${post.language} · ${post.frameworkUsed}`,
          badge: post.status,
          icon: FileText,
          onSelect: () => {
            closeAll();
            router.push(`/studio?postId=${post._id}`);
          },
        });
      }
    }

    return entries;
  }, [
    query,
    collections,
    activeCollection?._id,
    postResults,
    router,
    switchCollection,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [results.length, query]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      results[activeIdx]?.onSelect();
    }
  };

  const renderResultsList = () => (
    <div className="max-h-[360px] overflow-y-auto p-2">
      <div className="mb-1 flex items-center justify-between px-2.5 py-1">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
          {query.trim() ? "Search Results" : "Quick Jump"}
        </span>
        {loadingPosts ? (
          <span className="flex items-center gap-1 text-[10px] text-teal-400">
            <Loader2 className="h-3 w-3 animate-spin" /> Searching Vault...
          </span>
        ) : query.trim() ? (
          <span className="text-[10px] text-[var(--text-muted)]">
            {results.length} found
          </span>
        ) : null}
      </div>

      {results.length === 0 ? (
        <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
          No pages, accounts, or posts matched &ldquo;{query.trim()}&rdquo;.
        </div>
      ) : (
        <div className="space-y-0.5">
          {results.map((item, idx) => {
            const Icon = item.icon;
            const selected = idx === activeIdx;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={item.onSelect}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                  selected
                    ? "bg-teal-500/15 ring-1 ring-teal-500/30"
                    : "hover:bg-[var(--bg-subtle)]/75"
                }`}
              >
                {item.kind === "collection" ? (
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white shadow-sm"
                    style={{ backgroundColor: item.color || "#14b8a6" }}
                  >
                    {item.title.slice(0, 2).toUpperCase()}
                  </span>
                ) : Icon ? (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-teal-400">
                    <Icon className="h-4 w-4" />
                  </div>
                ) : null}

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {item.title}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                    {item.subtitle}
                  </p>
                </div>

                {item.badge ? (
                  <span className="shrink-0 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold capitalize text-[var(--text-secondary)]">
                    {item.badge}
                  </span>
                ) : null}

                <ArrowRight
                  className={`h-3.5 w-3.5 shrink-0 transition ${
                    selected
                      ? "translate-x-0 text-teal-400 opacity-100"
                      : "-translate-x-1 opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Command Search Bar */}
      <div
        ref={containerRef}
        className="relative hidden w-full max-w-md flex-1 md:block xl:max-w-lg"
      >
        <div
          className={`flex h-9 items-center gap-2 rounded-xl border px-3 transition-all ${
            open
              ? "border-teal-500/50 bg-[var(--bg-surface)] shadow-[0_0_0_3px_rgba(20,184,166,0.12)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 hover:border-teal-500/35 hover:bg-[var(--bg-subtle)]/90"
          }`}
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Search posts, pages, accounts..."
            aria-label="Global search"
            className="w-full min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          ) : (
            <kbd className="hidden shrink-0 items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-sans text-[10px] font-semibold text-[var(--text-muted)] lg:inline-flex">
              Ctrl K
            </kbd>
          )}
        </div>

        <AnimatePresence>
          {open ? (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.98 }}
              transition={{ duration: 0.14 }}
              className="absolute inset-x-0 top-11 z-50 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 shadow-2xl backdrop-blur-2xl"
            >
              {renderResultsList()}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Mobile Compact Search Trigger */}
      <button
        type="button"
        onClick={() => {
          setMobileModalOpen(true);
          setTimeout(() => mobileInputRef.current?.focus(), 60);
        }}
        aria-label="Search workspace"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)] transition hover:border-teal-500/40 hover:text-[var(--text-primary)] md:hidden"
      >
        <Search className="h-4 w-4" />
      </button>

      {/* Mobile Search Overlay Palette */}
      <AnimatePresence>
        {mobileModalOpen ? (
          <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-16 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileModalOpen(false)}
              className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.97 }}
              transition={{ duration: 0.16 }}
              className="relative z-10 w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 shadow-2xl backdrop-blur-2xl"
            >
              <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
                <Search className="h-4 w-4 shrink-0 text-teal-400" />
                <input
                  ref={mobileInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleInputKeyDown}
                  placeholder="Search posts, pages, accounts..."
                  className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setMobileModalOpen(false)}
                  aria-label="Close search"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {renderResultsList()}
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
