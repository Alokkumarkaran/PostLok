"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Archive,
  BarChart3,
  Bot,
  ChevronLeft,
  ChevronRight,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic2,
  Moon,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { useAuth } from "@frontend/components/auth/AuthProvider";
import {
  AuthLoadingScreen,
  AuthScreen,
} from "@frontend/components/auth/AuthScreen";
import { AccountCollectionSwitcher } from "@frontend/components/collections/AccountCollectionSwitcher";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import type { IntegrationHealth } from "@shared/types";
import { apiFetch } from "@frontend/lib/apiClient";
import { useTheme } from "./ThemeProvider";

const NAV_ITEMS = [
  {
    href: "/dashboard",
    label: "Dashboard",
    mobileLabel: "Home",
    subtitle: "Live Overview & Stats",
    icon: LayoutDashboard,
  },
  {
    href: "/studio",
    label: "Studio",
    mobileLabel: "Studio",
    subtitle: "Write & Render",
    icon: Sparkles,
  },
  {
    href: "/upload",
    label: "Upload Lab",
    mobileLabel: "Upload",
    subtitle: "AI Media Optimizer",
    icon: Upload,
  },
  {
    href: "/agent",
    label: "Automation",
    mobileLabel: "Automate",
    subtitle: "Fetch, Rewrite & Post",
    icon: Bot,
  },
  {
    href: "/analytics",
    label: "Analytics",
    mobileLabel: "Analytics",
    subtitle: "Graphs & Post Insights",
    icon: BarChart3,
  },
  {
    href: "/vault",
    label: "Content Vault",
    mobileLabel: "Vault",
    subtitle: "Queue & Publish",
    icon: Archive,
  },
  {
    href: "/collections",
    label: "Accounts",
    mobileLabel: "Accounts",
    subtitle: "FB, IG & YT Combos",
    icon: Layers,
  },
  {
    href: "/voices",
    label: "Brand Voices",
    mobileLabel: "Voices",
    subtitle: "Personas & Rules",
    icon: Mic2,
  },
  {
    href: "/settings",
    label: "Settings",
    mobileLabel: "Settings",
    subtitle: "APIs & Integrations",
    icon: Settings,
  },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { status: authStatus, user, logout } = useAuth();
  const { activeCollection, collections } = useCollections();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [health, setHealth] = useState<IntegrationHealth | null>(null);
  const [autoPilotActive, setAutoPilotActive] = useState(false);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [pathname]);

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
              Boolean(d.config.isEnabled && d.config.intervalMinutes > 0)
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

  const coreReady = Boolean(
    health?.mongodb.connected && health?.gemini.configured
  );

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Subtle Ambient Top Glow */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-72 bg-[radial-gradient(ellipse_75%_55%_at_50%_-15%,rgba(99,102,241,0.16),transparent)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_-15%,rgba(99,102,241,0.20),transparent)]"
      />

      {/* Desktop Left Collapsible Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 backdrop-blur-2xl transition-all duration-200 md:flex ${
          collapsed ? "w-[78px]" : "w-64"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--border-subtle)] px-4">
          <Link
            href="/studio"
            className="flex min-w-0 items-center gap-2.5 overflow-hidden"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/25">
              <Zap className="h-4 w-4" />
            </div>
            {!collapsed ? (
              <div className="min-w-0">
                <span className="block truncate font-display text-sm font-bold tracking-tight">
                  PostLok
                </span>
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  Autonomous Studio
                </p>
              </div>
            ) : null}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname?.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={`relative flex min-h-[46px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "text-indigo-600 dark:text-indigo-200"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]"
                } ${collapsed ? "justify-center px-0" : ""}`}
              >
                {active ? (
                  <motion.span
                    layoutId="desktop-nav-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-indigo-500/12 ring-1 ring-indigo-500/25 dark:bg-indigo-500/18"
                  />
                ) : null}
                <Icon className="relative z-10 h-4 w-4 shrink-0" />
                {!collapsed ? (
                  <div className="relative z-10 min-w-0 flex-1">
                    <span className="block truncate leading-tight">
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
        </nav>

        {/* Live System Status + Theme Footer */}
        <div className="space-y-2 border-t border-[var(--border-subtle)] p-3">
          {!collapsed ? (
            <Link
              href="/settings"
              className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-3 py-2.5 text-xs transition hover:border-indigo-500/35"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    health === null
                      ? "bg-zinc-400"
                      : coreReady
                        ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]"
                        : "bg-amber-500"
                  }`}
                />
                <span className="font-medium text-[var(--text-secondary)]">
                  {health === null
                    ? "Checking..."
                    : coreReady
                      ? "Systems Online"
                      : "Setup Check"}
                </span>
              </div>
              <Activity className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            </Link>
          ) : null}

          <button
            type="button"
            onClick={toggleTheme}
            title="Toggle theme"
            className={`flex min-h-[42px] w-full items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] ${
              collapsed ? "justify-center px-0" : "justify-between"
            }`}
          >
            <span className="flex items-center gap-2">
              {theme === "dark" ? (
                <Moon className="h-3.5 w-3.5 text-indigo-400" />
              ) : (
                <Sun className="h-3.5 w-3.5 text-amber-500" />
              )}
              {!collapsed ? (theme === "dark" ? "Dark Mode" : "Light Mode") : null}
            </span>
            {!collapsed ? (
              <span className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--text-muted)] ring-1 ring-[var(--border-subtle)]">
                Switch
              </span>
            ) : null}
          </button>

          {/* Authenticated User Card + Sign Out */}
          {user ? (
            <div
              className={`flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 p-2 ${
                collapsed ? "justify-center" : "justify-between gap-2"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-xs font-bold text-indigo-400">
                  {user.avatarInitials}
                </div>
                {!collapsed ? (
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {user.name}
                    </p>
                    <p className="truncate text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                      {user.role}
                    </p>
                  </div>
                ) : null}
              </div>
              {!collapsed ? (
                <button
                  type="button"
                  onClick={() => void logout()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </aside>

      {/* Main Column Wrapper */}
      <div
        className={`relative z-10 flex min-h-screen flex-col transition-all duration-200 ${
          collapsed ? "md:pl-[78px]" : "md:pl-64"
        }`}
      >
        {/* Unified Responsive Sticky Top Navbar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-3.5 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* Mobile Drawer Trigger */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-[var(--text-primary)] md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <Link
              href="/studio"
              className="flex items-center gap-2 md:hidden"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
                <Zap className="h-3.5 w-3.5" />
              </div>
              <span className="font-display text-sm font-bold tracking-tight">
                PostLok
              </span>
            </Link>

            <div className="hidden min-w-0 items-center gap-2 md:flex">
              <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)]">
                {currentNav.label}
              </span>
              <span className="hidden truncate text-xs text-[var(--text-muted)] xl:inline">
                {currentNav.subtitle}
              </span>
            </div>

            <div className="hidden h-5 w-px bg-[var(--border-subtle)] md:block" />

            {/* Interactive Navbar Account Collection Switcher Dropdown */}
            <div className="hidden md:block">
              <AccountCollectionSwitcher />
            </div>
          </div>

          {/* Right Quick Actions */}
          <div className="flex shrink-0 items-center gap-2">
            {autoPilotActive ? (
              <Link
                href="/agent"
                className="hidden items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-400 transition hover:bg-emerald-500/20 lg:inline-flex"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                Auto-Pilot ON
              </Link>
            ) : null}

            <Link
              href="/collections"
              className="hidden items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-indigo-500/40 sm:inline-flex"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  activeCollection?.platforms.facebook.configured ||
                  activeCollection?.platforms.instagram.configured ||
                  activeCollection?.platforms.youtube.configured
                    ? "bg-emerald-500"
                    : "bg-amber-500"
                }`}
              />
              {(() => {
                const count = activeCollection
                  ? [
                      activeCollection.platforms.facebook.configured,
                      activeCollection.platforms.instagram.configured,
                      activeCollection.platforms.youtube.configured,
                    ].filter(Boolean).length
                  : 0;
                return count > 0
                  ? `${count}/3 Socials Ready`
                  : `Connect (${collections.length})`;
              })()}
            </Link>

            {pathname !== "/studio" ? (
              <Link
                href="/studio"
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-semibold text-white shadow-sm shadow-indigo-500/20 transition hover:bg-indigo-500"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Post</span>
              </Link>
            ) : (
              <Link
                href="/agent"
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-semibold text-[var(--text-primary)] transition hover:border-indigo-500/40"
              >
                <Bot className="h-3.5 w-3.5 text-indigo-400" />
                <span className="hidden sm:inline">Agent Hub</span>
              </Link>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] md:hidden"
            >
              {theme === "dark" ? (
                <Moon className="h-4 w-4 text-indigo-400" />
              ) : (
                <Sun className="h-4 w-4 text-amber-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              title="Sign Out"
              aria-label="Sign Out"
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-rose-500/40 hover:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Content (re-keyed by activeCollection so switching gives 100% clean isolation) */}
        <main className="flex-1 pb-28 md:pb-10">
          <div
            key={activeCollectionId || "default"}
            className="mx-auto w-full max-w-[1440px] px-3.5 py-4 sm:px-6 sm:py-6"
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
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              className="fixed inset-y-0 left-0 flex w-72 max-w-[82vw] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
            >
              <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
                    <Zap className="h-4 w-4" />
                  </div>
                  <span className="font-display text-sm font-bold">
                    PostLok
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close menu"
                  className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-[var(--bg-subtle)]"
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

              <nav className="flex-1 space-y-1.5 overflow-y-auto p-3">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href ||
                    pathname?.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex min-h-[48px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                        active
                          ? "bg-indigo-500/15 text-indigo-500 ring-1 ring-indigo-500/30 dark:text-indigo-300"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <div>
                        <span className="block leading-tight">{item.label}</span>
                        <span className="block text-[11px] text-[var(--text-muted)]">
                          {item.subtitle}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </nav>

              <div className="space-y-2 border-t border-[var(--border-subtle)] p-3">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 text-xs font-medium"
                >
                  <span className="flex items-center gap-2">
                    {theme === "dark" ? (
                      <Moon className="h-3.5 w-3.5 text-indigo-400" />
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
                    className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-400"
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
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-1.5 pt-1 pb-[max(0.4rem,env(safe-area-inset-bottom))] backdrop-blur-2xl md:hidden">
        {NAV_ITEMS.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href || pathname?.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition ${
                active
                  ? "text-indigo-600 dark:text-indigo-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {active ? (
                <span className="absolute top-0.5 h-0.5 w-6 rounded-full bg-indigo-500" />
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
