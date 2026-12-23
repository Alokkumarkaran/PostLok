"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Edit3,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { useConfirmDelete } from "@frontend/components/layout/ConfirmDeleteProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import type {
  AccountCollectionDTO,
  CollectionVerifyResultDTO,
} from "@shared/types";

function getInitials(name: string): string {
  const parts = (name || "PL").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name || "PL").slice(0, 2).toUpperCase();
}

export default function CollectionsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { confirmDelete } = useConfirmDelete();
  const {
    collections,
    activeCollection,
    loading,
    switchCollection,
    refreshCollections,
    deleteCollection,
    verifyCollection,
    openCreateModal,
    openEditModal,
  } = useCollections();

  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [verifyMap, setVerifyMap] = useState<
    Record<string, CollectionVerifyResultDTO>
  >({});

  const totalConnectedPlatforms = collections.reduce(
    (sum, c) =>
      sum +
      (c.platforms.facebook.configured ? 1 : 0) +
      (c.platforms.instagram.configured ? 1 : 0) +
      (c.platforms.youtube.configured ? 1 : 0),
    0
  );
  const totalAutoPilots = collections.filter(
    (c) => c.stats.autoPilotEnabled
  ).length;
  const totalPostsAcrossAll = collections.reduce(
    (sum, c) => sum + c.stats.totalPosts,
    0
  );

  const handleVerify = async (col: AccountCollectionDTO) => {
    setVerifyingId(col._id);
    try {
      const res = await verifyCollection(col._id);
      setVerifyMap((prev) => ({ ...prev, [col._id]: res }));
      toast({
        title: `Verified ${col.name}`,
        description: `FB: ${res.facebook.ok ? "OK" : "—"} · IG: ${res.instagram.ok ? "OK" : "—"} · YT: ${res.youtube.ok ? "OK" : "—"}`,
        kind: "info",
      });
    } catch (err) {
      toast({
        title: "Verification failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDelete = async (col: AccountCollectionDTO) => {
    if (collections.length <= 1) {
      toast({
        title: "Cannot delete last collection",
        description: "Keep at least one account collection active.",
        kind: "error",
      });
      return;
    }
    confirmDelete({
      title: `Delete "${col.name}"?`,
      description:
        "This permanently deletes the account collection and ALL isolated data inside it. This action cannot be undone.",
      itemLabel: `${col.name}${col.handle ? ` (${col.handle})` : ""}`,
      details: [
        `${col.stats.totalPosts} post(s) & unreferenced generated media`,
        `${col.stats.sourcesCount} watchlist source(s) & analyzed posts`,
        `${col.stats.voicesCount} brand voice(s), run logs & automation config`,
      ],
      confirmLabel: "Delete Collection & All Data",
      onConfirm: async () => {
        setDeletingId(col._id);
        try {
          await deleteCollection(col._id);
          toast({
            title: `Deleted "${col.name}" & all collection data`,
            kind: "info",
          });
        } catch (err) {
          toast({
            title: "Delete failed",
            description: err instanceof Error ? err.message : "Error",
            kind: "error",
          });
          throw err;
        } finally {
          setDeletingId(null);
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            <Layers className="h-5 w-5 text-indigo-400" />
            Account Collections (Multi-Brand Hub)
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Group each brand&apos;s Facebook Page, Instagram Business &amp; YouTube Shorts into its own 100% isolated collection. Credentials are end-to-end encrypted in transit (RSA-OAEP-256) and stored encrypted in MongoDB (AES-256-GCM).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshCollections()}
            className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold hover:border-indigo-500/40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            New Collection
          </button>
        </div>
      </div>

      {/* Global Overview KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Total Collections</p>
          <p className="mt-1 font-display text-2xl font-bold">{collections.length}</p>
          <p className="text-[11px] text-[var(--text-muted)]">Isolated workspaces</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Connected Platforms</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-400">
            {totalConnectedPlatforms}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            of {collections.length * 3} possible slots
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Active Auto-Pilots</p>
          <p className="mt-1 font-display text-2xl font-bold text-indigo-400">
            {totalAutoPilots}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">Running independently</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Total Posts Managed</p>
          <p className="mt-1 font-display text-2xl font-bold">{totalPostsAcrossAll}</p>
          <p className="text-[11px] text-[var(--text-muted)]">Across all brands</p>
        </div>
      </div>

      {/* Collection Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {collections.map((col, idx) => {
          const isActive = activeCollection?._id === col._id;
          const vRes = verifyMap[col._id];
          const color = col.color || "#6366f1";

          return (
            <motion.div
              key={col._id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: idx * 0.04 }}
              className={`relative overflow-hidden rounded-2xl border bg-[var(--bg-surface)] p-5 shadow-sm transition ${
                isActive
                  ? "border-indigo-500/50 ring-1 ring-indigo-500/25"
                  : "border-[var(--border-subtle)] hover:border-indigo-500/35"
              }`}
            >
              {/* Brand Color Accent Bar */}
              <div
                className="absolute inset-x-0 top-0 h-1"
                style={{ backgroundColor: color }}
              />

              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-md"
                    style={{ backgroundColor: color }}
                  >
                    {getInitials(col.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate font-display text-base font-bold">
                        {col.name}
                      </h2>
                      {col.isDefault ? (
                        <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                          Primary
                        </span>
                      ) : null}
                      {isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-400">
                          <Check className="h-3 w-3" /> Active
                        </span>
                      ) : null}
                      {col.encryptedAtRest !== false ? (
                        <span
                          title="Stored in MongoDB with AES-256-GCM authenticated encryption"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-400"
                        >
                          <Lock className="h-2.5 w-2.5" /> Encrypted
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-[var(--text-muted)]">
                      {col.handle || "No handle set"} · {col.defaultLanguage} ·{" "}
                      {col.stats.autoPilotEnabled ? (
                        <span className="font-semibold text-emerald-400">
                          Auto-Pilot ON ({col.stats.autoPilotIntervalMinutes}m)
                        </span>
                      ) : (
                        "Auto-Pilot Off"
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(col)}
                    title="Edit collection & API credentials"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {collections.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => void handleDelete(col)}
                      disabled={deletingId === col._id}
                      title="Delete collection"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-rose-400 hover:bg-rose-500/10 disabled:opacity-50"
                    >
                      {deletingId === col._id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : null}
                </div>
              </div>

              {col.description ? (
                <p className="mt-2.5 text-xs text-[var(--text-secondary)]">
                  {col.description}
                </p>
              ) : null}

              {/* Platform Connection Pills */}
              <div className="mt-4 grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      label: "Facebook",
                      connected: col.platforms.facebook.configured,
                      source: col.platforms.facebook.source,
                      verifiedOk: vRes ? vRes.facebook.ok : null,
                      verifiedLabel: vRes?.facebook.ok
                        ? vRes.facebook.pageName || "Verified"
                        : "Token issue",
                    },
                    {
                      label: "Instagram",
                      connected: col.platforms.instagram.configured,
                      source: col.platforms.instagram.viaLinkedFacebookPage
                        ? "linked"
                        : col.platforms.instagram.source,
                      verifiedOk: vRes ? vRes.instagram.ok : null,
                      verifiedLabel: vRes?.instagram.ok
                        ? vRes.instagram.username
                          ? `@${vRes.instagram.username}`
                          : "Verified"
                        : "Token issue",
                    },
                    {
                      label: "YouTube",
                      connected: col.platforms.youtube.configured,
                      source: col.platforms.youtube.source,
                      verifiedOk: vRes ? vRes.youtube.ok : null,
                      verifiedLabel: vRes?.youtube.ok
                        ? vRes.youtube.channelTitle || "Verified"
                        : "Token issue",
                    },
                  ] as const
                ).map((plat) => (
                  <div
                    key={plat.label}
                    className={`rounded-xl border px-2.5 py-2 text-[11px] ${
                      plat.connected
                        ? "border-emerald-500/25 bg-emerald-500/8"
                        : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {plat.label}
                      </span>
                      {plat.connected ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                      {plat.verifiedOk !== null
                        ? plat.verifiedLabel
                        : plat.connected
                          ? plat.source === "env"
                            ? "Server .env"
                            : plat.source === "linked"
                              ? "Via FB Page"
                              : "Connected"
                          : "Not set"}
                    </p>
                  </div>
                ))}
              </div>

              {/* Isolated Collection Stats */}
              <div className="mt-3.5 grid grid-cols-4 gap-2 rounded-xl bg-[var(--bg-subtle)]/45 p-2.5 text-center">
                <div>
                  <p className="font-display text-sm font-bold">{col.stats.totalPosts}</p>
                  <p className="text-[10px] text-[var(--text-muted)]">Posts</p>
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-emerald-400">
                    {col.stats.publishedPosts}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)]">Posted</p>
                </div>
                <div>
                  <p className="font-display text-sm font-bold">{col.stats.sourcesCount}</p>
                  <p className="text-[10px] text-[var(--text-muted)]">Sources</p>
                </div>
                <div>
                  <p className="font-display text-sm font-bold">{col.stats.voicesCount}</p>
                  <p className="text-[10px] text-[var(--text-muted)]">Voices</p>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleVerify(col)}
                    disabled={verifyingId === col._id}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-indigo-500/40 hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {verifyingId === col._id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    )}
                    Verify
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      switchCollection(col._id, { silent: isActive });
                      router.push("/studio");
                    }}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-indigo-500/40 hover:text-[var(--text-primary)]"
                  >
                    <Sparkles className="h-3 w-3 text-indigo-400" />
                    Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      switchCollection(col._id, { silent: isActive });
                      router.push("/agent");
                    }}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-indigo-500/40 hover:text-[var(--text-primary)]"
                  >
                    <Bot className="h-3 w-3 text-violet-400" />
                    Automate
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    switchCollection(col._id, { silent: isActive });
                    router.push("/dashboard");
                  }}
                  className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
                >
                  {isActive ? "Open Dashboard" : "Switch & Open"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          );
        })}

        {/* Add New Collection Card */}
        <button
          type="button"
          onClick={openCreateModal}
          className="flex min-h-[240px] flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 p-6 text-center transition hover:border-indigo-500/50 hover:bg-indigo-500/5"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
            <Plus className="h-6 w-6" />
          </div>
          <div>
            <p className="font-display text-sm font-bold text-[var(--text-primary)]">
              Add Another Account Collection
            </p>
            <p className="mt-1 max-w-xs text-xs text-[var(--text-muted)]">
              Connect a separate Facebook Page, Instagram account &amp; YouTube channel with its own isolated posts, watchlist &amp; Auto-Pilot.
            </p>
          </div>
        </button>
      </div>
    </div>
  );
}
