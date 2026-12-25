"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Database,
  Edit3,
  Layers,
  Lock,
  LogOut,
  RefreshCw,
  Settings as SettingsIcon,
  Share2,
  ShieldCheck,
  Sparkles,
  Timer,
  Video,
  Webhook,
} from "lucide-react";
import { useAuth } from "@frontend/components/auth/AuthProvider";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import type { IntegrationHealth } from "@shared/types";
import { apiFetch } from "@frontend/lib/apiClient";

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const { activeCollection, collections, openEditModal } = useCollections();
  const { toast } = useToast();
  const [health, setHealth] = useState<IntegrationHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [updatingPw, setUpdatingPw] = useState(false);

  const checkHealth = useCallback(async (verifyMeta = true) => {
    setLoading(true);
    try {
      const res = await apiFetch(
        verifyMeta ? "/api/health?verifyMeta=1" : "/api/health",
        { cache: "no-store" }
      );
      const data = (await res.json()) as IntegrationHealth;
      setHealth(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkHealth(true);
  }, [checkHealth]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || newPassword.length < 8) {
      toast({
        title: "Invalid password input",
        description: "New password must be at least 8 characters long.",
        kind: "error",
      });
      return;
    }
    setUpdatingPw(true);
    try {
      const res = await apiFetch("/api/auth/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Password update failed");
      setCurrentPassword("");
      setNewPassword("");
      toast({
        title: "Password updated cleanly",
        description: "Your workspace password has been rotated.",
        kind: "success",
      });
    } catch (err) {
      toast({
        title: "Password update failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setUpdatingPw(false);
    }
  };

  const StatusBadge = ({ ok, label }: { ok: boolean; label: string }) => (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
        ok
          ? "bg-emerald-500/15 text-emerald-500"
          : "bg-amber-500/15 text-amber-500"
      }`}
    >
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" />
      )}
      {label}
    </span>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            <SettingsIcon className="h-5 w-5 text-teal-400" />
            Integrations &amp; System Health
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Live environment diagnostics for MongoDB Atlas, Gemini AI SDK, Scraper APIs, and Meta Graph API v26.0.
          </p>
        </div>

        <button
          type="button"
          onClick={() => checkHealth(true)}
          className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-semibold hover:border-teal-500/40"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Re-check Connections
        </button>
      </div>

      {/* Active Collection Quick Banner */}
      {activeCollection ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-teal-500/25 bg-teal-500/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="h-3 w-3 shrink-0 rounded-full"
              style={{ backgroundColor: activeCollection.color || "#14b8a6" }}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                Showing social status for: {activeCollection.name}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Facebook, Instagram &amp; YouTube tokens are configured individually per account collection ({collections.length} total).
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openEditModal(activeCollection)}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-semibold text-white hover:bg-teal-500"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Collection APIs
            </button>
            <Link
              href="/collections"
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold hover:border-teal-500/40"
            >
              <Layers className="h-3.5 w-3.5" />
              All Accounts
            </Link>
          </div>
        </div>
      ) : null}

      {loading && !health ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl bg-[var(--bg-surface)]"
            />
          ))}
        </div>
      ) : health ? (
        <div className="space-y-4">
          {(() => {
            const checks = [
              health.mongodb.connected,
              health.gemini.configured,
              Boolean(health.cloudflareImage?.configured),
              true, // Free Native Scraper is always active
              health.facebook.configured,
              Boolean(health.instagram?.configured),
              Boolean(health.youtube?.configured),
              health.cron.configured,
            ];
            const readyCount = checks.filter(Boolean).length;
            const totalCount = checks.length;
            return (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Platform Readiness: {readyCount} / {totalCount} Integrations Ready
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {Math.round((readyCount / totalCount) * 100)}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all"
                    style={{ width: `${(readyCount / totalCount) * 100}%` }}
                  />
                </div>
              </div>
            );
          })()}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {/* MongoDB Atlas */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 text-emerald-400" />
                <h2 className="font-display text-base font-semibold">
                  MongoDB Atlas
                </h2>
              </div>
              <StatusBadge
                ok={health.mongodb.connected}
                label={health.mongodb.connected ? "Connected" : "Needs Setup"}
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.mongodb.message}
            </p>
            <div className="rounded-xl bg-[var(--bg-subtle)]/70 p-3 font-mono text-[11px] text-[var(--text-muted)]">
              MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/postlok
            </div>
          </div>

          {/* Gemini API */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-5 w-5 text-teal-400" />
                <h2 className="font-display text-base font-semibold">
                  Google Gemini (@google/genai)
                </h2>
              </div>
              <StatusBadge
                ok={health.gemini.configured}
                label={health.gemini.configured ? "Ready" : "Key Missing"}
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.gemini.message}
            </p>
            <div className="space-y-1 rounded-xl bg-[var(--bg-subtle)]/70 p-3 text-[11px] text-[var(--text-secondary)]">
              <div>Triage Agent: {health.gemini.models.triage}</div>
              <div>
                Human Writer: {health.gemini.models.writerPrimary} (fallback:{" "}
                {health.gemini.models.writerFallback})
              </div>
              <div>
                Primary Image Engine:{" "}
                {health.cloudflareImage?.configured
                  ? "Cloudflare Workers AI (FLUX.1 Schnell)"
                  : health.gemini.models.imageDefault}
              </div>
            </div>
          </div>

          {/* Cloudflare Workers AI FLUX Image Engine */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-5 w-5 text-amber-400" />
                <h2 className="font-display text-base font-semibold">
                  Cloudflare Workers AI (FLUX.1)
                </h2>
              </div>
              <StatusBadge
                ok={Boolean(health.cloudflareImage?.configured)}
                label={health.cloudflareImage?.configured ? "Active Default" : "Optional"}
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.cloudflareImage?.message}
            </p>
            <div className="rounded-xl bg-[var(--bg-subtle)]/70 p-3 font-mono text-[11px] text-[var(--text-muted)]">
              CLOUDFLARE_IMAGE_API_URL=... &amp; CLOUDFLARE_IMAGE_API_KEY=...
            </div>
          </div>

          {/* Scraper Service */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Webhook className="h-5 w-5 text-amber-400" />
                <h2 className="font-display text-base font-semibold">
                  Social Scraper Adapter
                </h2>
              </div>
              <StatusBadge
                ok={
                  health.scraper.scrapeCreatorsConfigured ||
                  health.scraper.apifyConfigured
                }
                label={
                  health.scraper.mode === "demo-fallback"
                    ? "Demo & Paste Active"
                    : `${health.scraper.mode.toUpperCase()} Active`
                }
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.scraper.message}
            </p>
            <div className="rounded-xl bg-[var(--bg-subtle)]/70 p-3 font-mono text-[11px] text-[var(--text-muted)]">
              SCRAPECREATORS_API_KEY=... or APIFY_API_TOKEN=...
            </div>
          </div>

          {/* Meta Graph API */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Share2 className="h-5 w-5 text-sky-400" />
                <h2 className="font-display text-base font-semibold">
                  Meta Graph API ({health.facebook.graphVersion})
                </h2>
              </div>
              <StatusBadge
                ok={health.facebook.configured}
                label={health.facebook.configured ? "Configured" : "Optional"}
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.facebook.message}
            </p>
            {health.facebook.liveVerification ? (
              <div
                className={`rounded-xl border p-3 text-xs leading-relaxed ${
                  health.facebook.liveVerification.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300"
                }`}
              >
                <div className="font-semibold">
                  {health.facebook.liveVerification.ok
                    ? `Live Token Verified (${health.facebook.liveVerification.tokenType.toUpperCase()})`
                    : "Live Token Check Failed"}
                </div>
                <p className="mt-1">{health.facebook.liveVerification.message}</p>
              </div>
            ) : null}
            <div className="rounded-xl bg-[var(--bg-subtle)]/70 p-3 text-[11px] text-[var(--text-muted)]">
              Managed per brand under <strong className="text-[var(--text-primary)]">Accounts → Edit → Facebook Page</strong>.
            </div>
          </div>

          {/* Instagram Business / Reels */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Camera className="h-5 w-5 text-pink-400" />
                <h2 className="font-display text-base font-semibold">
                  Instagram Business &amp; Reels
                </h2>
              </div>
              <StatusBadge
                ok={Boolean(health.instagram?.configured && health.instagram?.mediaPublicUrlReady)}
                label={
                  health.instagram?.configured
                    ? health.instagram?.mediaPublicUrlReady
                      ? "Ready"
                      : "Needs HTTPS Media URL"
                    : "Optional"
                }
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.instagram?.message ||
                "Link an Instagram Professional account to your Facebook Page or set INSTAGRAM_ACCOUNT_ID."}
            </p>
            {health.instagram?.liveVerification ? (
              <div
                className={`rounded-xl border p-3 text-xs leading-relaxed ${
                  health.instagram.liveVerification.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300"
                }`}
              >
                <div className="font-semibold">
                  {health.instagram.liveVerification.ok
                    ? `Verified @${health.instagram.liveVerification.username || health.instagram.liveVerification.igAccountId}`
                    : "Instagram Verification Failed"}
                </div>
                <p className="mt-1">{health.instagram.liveVerification.message}</p>
              </div>
            ) : null}
            <div className="rounded-xl bg-[var(--bg-subtle)]/70 p-3 text-[11px] text-[var(--text-muted)]">
              Managed per brand under <strong className="text-[var(--text-primary)]">Accounts → Edit → Instagram</strong> (or auto-linked via this collection&apos;s Facebook Page).
            </div>
          </div>

          {/* YouTube Data API v3 (Shorts) */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Video className="h-5 w-5 text-rose-400" />
                <h2 className="font-display text-base font-semibold">
                  YouTube Data API v3 (Shorts)
                </h2>
              </div>
              <StatusBadge
                ok={Boolean(health.youtube?.configured)}
                label={
                  health.youtube?.configured
                    ? `Ready (${health.youtube.privacyStatus})`
                    : "Optional"
                }
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.youtube?.message ||
                "Free YouTube Shorts uploads (10,000 free quota units/day) via Google OAuth 2.0."}
            </p>
            {health.youtube?.liveVerification ? (
              <div
                className={`rounded-xl border p-3 text-xs leading-relaxed ${
                  health.youtube.liveVerification.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300"
                }`}
              >
                <div className="font-semibold">
                  {health.youtube.liveVerification.ok
                    ? `Channel Verified: ${health.youtube.liveVerification.channelTitle || health.youtube.liveVerification.channelId}`
                    : "YouTube Channel Check Failed"}
                </div>
                <p className="mt-1">{health.youtube.liveVerification.message}</p>
              </div>
            ) : null}
            <div className="rounded-xl bg-[var(--bg-subtle)]/70 p-3 text-[11px] text-[var(--text-muted)]">
              Managed per brand under <strong className="text-[var(--text-primary)]">Accounts → Edit → YouTube Shorts</strong>.
            </div>
          </div>

          {/* Cron Automation */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Timer className="h-5 w-5 text-amber-400" />
                <h2 className="font-display text-base font-semibold">
                  Autonomous Cron Endpoint (/api/cron/agent)
                </h2>
              </div>
              <StatusBadge
                ok={health.cron.configured}
                label={health.cron.configured ? "Secured" : "Set CRON_SECRET"}
              />
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {health.cron.message} Invoke via GET with{" "}
              <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">
                Authorization: Bearer &lt;CRON_SECRET&gt;
              </code>{" "}
              from Vercel Cron, GitHub Actions, or an external scheduler.
            </p>
          </div>
        </div>
        </div>
      ) : null}

      {/* Account & Password Security */}
      {user ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/15 text-sm font-bold text-teal-400">
                {user.avatarInitials}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-sm font-semibold">
                    {user.name}
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-teal-400">
                    <ShieldCheck className="h-3 w-3" />
                    {user.role}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">{user.email}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/15"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>

          <form
            onSubmit={handleChangePassword}
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Current Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-teal-500"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                New Password (min. 8 chars)
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New strong password"
                  className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-teal-500"
                />
              </div>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={updatingPw}
                className="min-h-[42px] w-full rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white transition hover:bg-teal-500 disabled:opacity-50"
              >
                {updatingPw ? "Updating..." : "Update Password"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
