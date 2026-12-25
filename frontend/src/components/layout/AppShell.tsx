"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Archive,
  BarChart3,
  Bot,
  ChevronDown,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircleReply,
  Mic2,
  Moon,
  Pin,
  PinOff,
  Plus,
  Radar,
  Settings,
  Sparkles,
  Sun,
  Upload,
  X,
} from "lucide-react";
import { BrandLogo } from "@frontend/components/shared/BrandLogo";
import { useAuth } from "@frontend/components/auth/AuthProvider";
import {
  AuthLoadingScreen,
  AuthScreen,
} from "@frontend/components/auth/AuthScreen";
import { AccountCollectionSwitcher } from "@frontend/components/collections/AccountCollectionSwitcher";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import type { IntegrationHealth } from "@shared/types";
import { apiFetch } from "@frontend/lib/apiClient";
import { NavbarSearch } from "./NavbarSearch";
import { useTheme } from "./ThemeProvider";

interface NavItem {
  href: string;
  label: string;
  mobileLabel: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  group: "create" | "grow" | "manage";
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    mobileLabel: "Home",
    subtitle: "Overview & Live Stats",
    icon: LayoutDashboard,
    group: "create",
  },
  {
    href: "/studio",
    label: "Studio",
    mobileLabel: "Studio",
    subtitle: "Write & Render Reels",
    icon: Sparkles,
    group: "create",
  },
  {
    href: "/upload",
    label: "Upload Lab",
    mobileLabel: "Upload",
    subtitle: "AI Media Optimizer",
    icon: Upload,
    group: "create",
  },
  {
    href: "/agent",
    label: "Automation",
    mobileLabel: "Automate",
    subtitle: "Fetch, Rewrite & Post",
    icon: Bot,
    group: "grow",
  },
  {
    href: "/comments",
    label: "Comments",
    mobileLabel: "Inbox",
    subtitle: "AI Replies & Rules",
    icon: MessageCircleReply,
    group: "grow",
  },
  {
    href: "/analytics",
    label: "Analytics",
    mobileLabel: "Analytics",
    subtitle: "Graphs & Insights",
    icon: BarChart3,
    group: "grow",
  },
  {
    href: "/vault",
    label: "Content Vault",
    mobileLabel: "Vault",
    subtitle: "Queue & Publish",
    icon: Archive,
    group: "grow",
  },
  {
    href: "/trends",
    label: "Local Trends",
    mobileLabel: "Trends",
    subtitle: "Hyperlocal Buzz",
    icon: Radar,
    group: "grow",
  },
  {
    href: "/collections",
    label: "Accounts",
    mobileLabel: "Accounts",
    subtitle: "FB, IG & YT Combos",
    icon: Layers,
    group: "manage",
  },
  {
    href: "/voices",
    label: "Brand Voices",
    mobileLabel: "Voices",
    subtitle: "Personas & Rules",
    icon: Mic2,
    group: "manage",
  },
  {
    href: "/settings",
    label: "Settings",
    mobileLabel: "Settings",
    subtitle: "APIs & Health",
    icon: Settings,
    group: "manage",
  },
] as const;

const NAV_GROUPS: Array<{ id: NavItem["group"]; label: string }> = [
  { id: "create", label: "Create" },
  { id: "grow", label: "Automate & Vault" },
  { id: "manage", label: "Workspace" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { status: authStatus, user, logout } = useAuth();
  const { activeCollection, collections } = useCollections();
  const { theme, toggleTheme } = useTheme();

  // Default: minimal icon rail (64px) that smoothly opens when hovered and closes on mouse leave
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [health, setHealth] = useState<IntegrationHealth | null>(null);
  const [autoPilotActive, setAutoPilotActive] = useState(false);
  const hoverCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const sidebarExpanded = sidebarPinned || sidebarHovered;

  const handleSidebarMouseEnter = () => {
    if (hoverCloseTimer.current) {
      clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
    setSidebarHovered(true);
  };

  const handleSidebarMouseLeave = () => {
    if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = setTimeout(() => {
      setSidebarHovered(false);
    }, 90);
  };

  useEffect(() => {
    return () => {
      if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current);
    };
  }, []);

  useEffect(() => {
    setMobileDrawerOpen(false);
    setUserMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    if (authStatus === "unauthenticated" && pathname !== "/login") {
      router.replace("/login");
    } else if (authStatus === "authenticated" && pathname === "/login") {
      router.replace("/studio");
    }
  }, [authStatus, pathname, router]);

  const activeCollectionId = activeCollection?._id || "";

  useEffect(() => {
    if (authStatus !== "authenticated") {
      setHealth(null);
      setAutoPilotActive(false);
      return;
    }

    apiFetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: IntegrationHealth | null) => {
        if (d && "mongodb" in d) setHealth(d);
      })
      .catch(() => {});

    const syncScheduler = () => {
      apiFetch("/api/agent/config")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.config) {
            setAutoPilotActive(
              Boolean(
                d.config.isEnabled &&
                  ((d.config.scheduleMode === "daily_times" &&
                    Array.isArray(d.config.dailyTimes) &&
                    d.config.dailyTimes.length > 0) ||
                    d.config.intervalMinutes > 0)
              )
            );
          }
        })
        .catch(() => {});
    };

    syncScheduler();
    const timer = setInterval(syncScheduler, 60_000);
    return () => clearInterval(timer);
  }, [authStatus, activeCollectionId]);

  if (authStatus === "loading") {
    return <AuthLoadingScreen />;
  }

  if (authStatus === "unauthenticated") {
    return <AuthScreen />;
  }

  if (pathname === "/login") {
    return <AuthLoadingScreen message="Opening PostLok Studio..." />;
  }

  const currentNav =
    NAV_ITEMS.find(
      (item) => pathname === item.href || pathname?.startsWith(`${item.href}/`)
    ) || NAV_ITEMS[0];
  const CurrentNavIcon = currentNav.icon;

  const coreReady = Boolean(
    health?.mongodb.connected && health?.gemini.configured
  );

  const fbOn = Boolean(activeCollection?.platforms.facebook.configured);
  const igOn = Boolean(activeCollection?.platforms.instagram.configured);
  const ytOn = Boolean(activeCollection?.platforms.youtube.configured);
  const connectedCount = [fbOn, igOn, ytOn].filter(Boolean).length;

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Subtle Ambient Top Glow matching PostLok Teal + Copper Emblem */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-72 bg-[radial-gradient(ellipse_65%_55%_at_35%_-15%,rgba(20,184,166,0.14),transparent),radial-gradient(ellipse_55%_45%_at_75%_-15%,rgba(217,119,6,0.09),transparent)] dark:bg-[radial-gradient(ellipse_65%_55%_at_35%_-15%,rgba(20,184,166,0.22),transparent),radial-gradient(ellipse_55%_45%_at_75%_-15%,rgba(217,119,6,0.12),transparent)]"
      />

      {/* Desktop Hover-Expand Minimal Icon Rail Sidebar */}
      <aside
        onMouseEnter={handleSidebarMouseEnter}
        onMouseLeave={handleSidebarMouseLeave}
        className={`fixed inset-y-0 left-0 z-40 hidden flex-col overflow-hidden border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 backdrop-blur-2xl transition-[width,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] md:flex ${
          sidebarExpanded
            ? "w-[248px] shadow-[16px_0_48px_-16px_rgba(0,0,0,0.42)]"
            : "w-[64px] shadow-none"
        }`}
      >
        {/* Sidebar Brand Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
          <Link
            href="/studio"
            className="flex min-w-0 items-center gap-2.5 overflow-hidden"
          >
            <BrandLogo size="md" />
            <div
              className={`min-w-0 whitespace-nowrap transition-opacity duration-150 ${
                sidebarExpanded ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
            >
              <span className="block font-display text-sm font-bold tracking-tight">
                PostLok
              </span>
              <p className="text-[10px] font-medium text-[var(--text-muted)]">
                Autonomous Studio
              </p>
            </div>
          </Link>

          {sidebarExpanded ? (
            <button
              type="button"
              onClick={() => setSidebarPinned((p) => !p)}
              title={
                sidebarPinned
                  ? "Unpin sidebar (auto-collapse on mouse leave)"
                  : "Pin sidebar open"
              }
              aria-label={sidebarPinned ? "Unpin sidebar" : "Pin sidebar"}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition ${
                sidebarPinned
                  ? "border-teal-500/40 bg-teal-500/15 text-teal-400"
                  : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {sidebarPinned ? (
                <PinOff className="h-3.5 w-3.5" />
              ) : (
                <Pin className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}
        </div>

        {/* Grouped Navigation Rail */}
        <nav className="flex-1 space-y-3 overflow-x-hidden overflow-y-auto px-2 py-3">
          {NAV_GROUPS.map((group, gIdx) => {
            const items = NAV_ITEMS.filter((item) => item.group === group.id);
            return (
              <div key={group.id} className="space-y-1">
                {gIdx > 0 ? (
                  <div className="mx-2 my-1.5 border-t border-[var(--border-subtle)]" />
                ) : null}

                {sidebarExpanded ? (
                  <p className="px-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] whitespace-nowrap">
                    {group.label}
                  </p>
                ) : null}

                {items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href ||
                    pathname?.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`group relative flex h-10 items-center rounded-xl transition-colors ${
                        sidebarExpanded ? "gap-3 px-2.5" : "justify-center px-0"
                      } ${
                        active
                          ? "text-teal-600 dark:text-teal-200"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="desktop-nav-pill"
                          transition={{
                            type: "spring",
                            stiffness: 420,
                            damping: 34,
                          }}
                          className="absolute inset-0 rounded-xl bg-gradient-to-r from-teal-500/15 via-emerald-500/10 to-amber-500/8 ring-1 ring-teal-500/35 dark:from-teal-500/20 dark:via-emerald-500/12 dark:to-amber-500/10"
                        />
                      ) : null}

                      {active ? (
                        <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-gradient-to-b from-teal-400 to-amber-400 shadow-[0_0_8px_rgba(20,184,166,0.85)]" />
                      ) : null}

                      <Icon
                        className={`relative z-10 h-[18px] w-[18px] shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                          active ? "text-teal-500 dark:text-teal-300" : ""
                        }`}
                      />

                      {sidebarExpanded ? (
                        <div className="relative z-10 min-w-0 flex-1 whitespace-nowrap">
                          <span className="block truncate text-[13px] font-semibold leading-tight">
                            {item.label}
                          </span>
                          <span className="block truncate text-[10px] font-normal text-[var(--text-muted)]">
                            {item.subtitle}
                          </span>
                        </div>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Minimal Footer (Adapts cleanly between Icon Rail and Expanded Sidebar) */}
        <div className="space-y-1.5 border-t border-[var(--border-subtle)] p-2">
          <Link
            href="/settings"
            title={
              health === null
                ? "Checking system status..."
                : coreReady
                  ? "Systems Online"
                  : "Setup Check Needed"
            }
            className={`flex h-9 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 text-xs transition hover:border-teal-500/35 ${
              sidebarExpanded ? "justify-between px-2.5" : "justify-center px-0"
            }`}
          >
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  health === null
                    ? "bg-zinc-400"
                    : coreReady
                      ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.75)]"
                      : "bg-amber-500"
                }`}
              />
              {sidebarExpanded ? (
                <span className="whitespace-nowrap text-[11px] font-medium text-[var(--text-secondary)]">
                  {health === null
                    ? "Checking..."
                    : coreReady
                      ? "Systems Online"
                      : "Setup Check"}
                </span>
              ) : null}
            </div>
            {sidebarExpanded ? (
              <Activity className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            ) : null}
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className={`flex h-9 w-full items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 text-xs font-medium text-[var(--text-secondary)] transition hover:border-teal-500/35 hover:text-[var(--text-primary)] ${
              sidebarExpanded ? "justify-between px-2.5" : "justify-center px-0"
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              {theme === "dark" ? (
                <Moon className="h-3.5 w-3.5 shrink-0 text-teal-400" />
              ) : (
                <Sun className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              )}
              {sidebarExpanded ? (
                <span className="text-[11px]">
                  {theme === "dark" ? "Dark Theme" : "Light Theme"}
                </span>
              ) : null}
            </span>
            {sidebarExpanded ? (
              <span className="rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] ring-1 ring-[var(--border-subtle)]">
                Switch
              </span>
            ) : null}
          </button>

          {user ? (
            <div
              className={`flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-1.5 ${
                sidebarExpanded ? "justify-between gap-2" : "justify-center"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <div
                  title={`${user.name} (${user.role})`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/20 text-[11px] font-bold text-teal-400 ring-1 ring-teal-500/25"
                >
                  {user.avatarInitials}
                </div>
                {sidebarExpanded ? (
                  <div className="min-w-0 whitespace-nowrap">
                    <p className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                      {user.name}
                    </p>
                    <p className="truncate text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
                      {user.role}
                    </p>
                  </div>
                ) : null}
              </div>
              {sidebarExpanded ? (
                <button
                  type="button"
                  onClick={() => void logout()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </aside>

      {/* Main Column Wrapper — smoothly adjusts padding with hover/pinned sidebar + fixed top navbar */}
      <div
        className={`relative z-10 flex min-h-screen flex-col pt-[60px] transition-[padding] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarExpanded ? "md:pl-[248px]" : "md:pl-[64px]"
        }`}
      >
        {/* Clean, Glassmorphic 3-Zone Fixed Top Navbar */}
        <header
          className={`fixed top-0 right-0 left-0 z-30 flex h-[60px] items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-3.5 shadow-[0_6px_28px_-14px_rgba(0,0,0,0.5)] backdrop-blur-2xl transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:gap-4 sm:px-5 lg:px-7 ${
            sidebarExpanded ? "md:left-[248px]" : "md:left-[64px]"
          }`}
        >
          {/* Zone 1 (Left): Navigation Context & Account Collection Switcher */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-[var(--text-primary)] transition hover:border-teal-500/40 md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <Link
              href="/studio"
              className="flex items-center gap-2 md:hidden"
            >
              <BrandLogo size="sm" />
              <span className="font-display text-sm font-bold tracking-tight">
                PostLok
              </span>
            </Link>

            {/* Desktop Clean Active-Page Pill */}
            <div className="hidden items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-2.5 py-1.5 md:flex">
              <CurrentNavIcon className="h-3.5 w-3.5 shrink-0 text-teal-400" />
              <span className="whitespace-nowrap text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                {currentNav.label}
              </span>
            </div>

            <div className="hidden h-4 w-px bg-[var(--border-subtle)] md:block" />

            <div className="hidden md:block">
              <AccountCollectionSwitcher />
            </div>
          </div>

          {/* Zone 2 (Center): Global Command Search Bar */}
          <div className="flex flex-1 items-center justify-end md:justify-center">
            <NavbarSearch />
          </div>

          {/* Zone 3 (Right): Status Pills, Primary CTA, Theme & Account Menu */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Grouped Status Strip */}
            <div className="hidden items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-1 lg:flex">
              {autoPilotActive ? (
                <Link
                  href="/agent"
                  title="Auto-Pilot Scheduler is active"
                  className="flex h-7 items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 text-[11px] font-semibold text-emerald-400 transition hover:bg-emerald-500/25"
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Auto-Pilot
                </Link>
              ) : null}

              <Link
                href="/collections"
                title="Connected platforms in active collection"
                className="flex h-7 items-center gap-2 rounded-lg px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <span className="flex items-center gap-1">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      fbOn ? "bg-sky-400" : "bg-zinc-500/40"
                    }`}
                  />
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      igOn ? "bg-pink-400" : "bg-zinc-500/40"
                    }`}
                  />
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      ytOn ? "bg-rose-400" : "bg-zinc-500/40"
                    }`}
                  />
                </span>
                <span className="whitespace-nowrap tabular-nums">
                  {connectedCount > 0
                    ? `${connectedCount}/3 Live`
                    : `Accounts (${collections.length})`}
                </span>
              </Link>
            </div>

            {/* Primary Workspace Action */}
            {pathname !== "/studio" ? (
              <Link
                href="/studio"
                className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-3 text-xs font-semibold text-white shadow-sm shadow-teal-500/25 transition hover:brightness-110"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden whitespace-nowrap sm:inline">
                  New Post
                </span>
              </Link>
            ) : (
              <Link
                href="/agent"
                className="flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs font-semibold text-[var(--text-primary)] transition hover:border-teal-500/40"
              >
                <Bot className="h-3.5 w-3.5 text-teal-400" />
                <span className="hidden whitespace-nowrap sm:inline">
                  Automation
                </span>
              </Link>
            )}

            {/* Theme Switcher */}
            <button
              type="button"
              onClick={toggleTheme}
              title={
                theme === "dark"
                  ? "Switch to Light Mode"
                  : "Switch to Dark Mode"
              }
              aria-label="Toggle color theme"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)] transition hover:border-teal-500/40 hover:text-[var(--text-primary)]"
            >
              {theme === "dark" ? (
                <Moon className="h-4 w-4 text-teal-400" />
              ) : (
                <Sun className="h-4 w-4 text-amber-500" />
              )}
            </button>

            {/* User Account Dropdown Menu */}
            {user ? (
              <div ref={userMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  title={`${user.name} (${user.role})`}
                  className="flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-1 pr-2 transition hover:border-teal-500/40"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-teal-500/25 to-emerald-500/25 text-[11px] font-bold text-teal-400 ring-1 ring-teal-500/30">
                    {user.avatarInitials}
                  </span>
                  <ChevronDown
                    className={`hidden h-3.5 w-3.5 text-[var(--text-muted)] transition sm:block ${
                      userMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                <AnimatePresence>
                  {userMenuOpen ? (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.14 }}
                      role="menu"
                      className="absolute right-0 top-11 z-50 w-60 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-1.5 shadow-2xl backdrop-blur-2xl"
                    >
                      <div className="border-b border-[var(--border-subtle)] px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {user.name}
                          </p>
                          <span className="rounded-md bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-teal-400">
                            {user.role}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                          {user.email}
                        </p>
                      </div>

                      <div className="mt-1 space-y-0.5">
                        <Link
                          href="/collections"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          <Layers className="h-3.5 w-3.5 text-teal-400" />
                          Account Collections
                        </Link>
                        <Link
                          href="/settings"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          <Settings className="h-3.5 w-3.5 text-teal-400" />
                          Settings &amp; Health
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            void logout();
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-400 transition hover:bg-rose-500/12"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          Sign Out
                        </button>
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            ) : null}
          </div>
        </header>

        {/* Main Workspace Content (re-keyed by activeCollection for 100% isolation) */}
        <main className="w-full flex-1 pb-24 md:pb-10">
          <div
            key={activeCollectionId || "default"}
            className="w-full min-w-0 px-3 py-3.5 sm:px-5 sm:py-5 lg:px-7 2xl:px-10"
          >
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Slide-Over Navigation Drawer */}
      <AnimatePresence>
        {mobileDrawerOpen ? (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              className="fixed inset-y-0 left-0 flex w-72 max-w-[84vw] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 shadow-2xl backdrop-blur-2xl"
            >
              <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4">
                <div className="flex items-center gap-2.5">
                  <BrandLogo size="sm" />
                  <div>
                    <span className="block font-display text-sm font-bold leading-tight">
                      PostLok
                    </span>
                    <span className="block text-[10px] text-[var(--text-muted)]">
                      Autonomous Studio
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close menu"
                  className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="border-b border-[var(--border-subtle)] p-3">
                <AccountCollectionSwitcher
                  compact
                  onSelect={() => setMobileDrawerOpen(false)}
                />
              </div>

              <nav className="flex-1 space-y-3 overflow-y-auto p-3">
                {NAV_GROUPS.map((group) => {
                  const items = NAV_ITEMS.filter((i) => i.group === group.id);
                  return (
                    <div key={group.id} className="space-y-1">
                      <p className="px-2 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        {group.label}
                      </p>
                      {items.map((item) => {
                        const Icon = item.icon;
                        const active =
                          pathname === item.href ||
                          pathname?.startsWith(`${item.href}/`);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
                              active
                                ? "bg-teal-500/15 text-teal-500 ring-1 ring-teal-500/30 dark:text-teal-300"
                                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <div>
                              <span className="block text-[13px] font-semibold leading-tight">
                                {item.label}
                              </span>
                              <span className="block text-[10px] text-[var(--text-muted)]">
                                {item.subtitle}
                              </span>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  );
                })}
              </nav>

              <div className="space-y-2 border-t border-[var(--border-subtle)] p-3">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="flex min-h-[42px] w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 text-xs font-medium"
                >
                  <span className="flex items-center gap-2">
                    {theme === "dark" ? (
                      <Moon className="h-3.5 w-3.5 text-teal-400" />
                    ) : (
                      <Sun className="h-3.5 w-3.5 text-amber-500" />
                    )}
                    {theme === "dark" ? "Dark Mode" : "Light Mode"}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Switch
                  </span>
                </button>

                {user ? (
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="flex min-h-[42px] w-full items-center justify-between rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-400"
                  >
                    <span className="truncate">Sign Out ({user.name})</span>
                    <LogOut className="h-3.5 w-3.5 shrink-0" />
                  </button>
                ) : null}
              </div>
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-1 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:hidden">
        {NAV_ITEMS.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href || pathname?.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition ${
                active
                  ? "bg-teal-500/10 text-teal-600 dark:text-teal-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {active ? (
                <span className="absolute top-0.5 h-0.5 w-6 rounded-full bg-gradient-to-r from-teal-400 to-amber-400" />
              ) : null}
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.mobileLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
