"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  ChevronDown,
  Layers,
  Plus,
  Settings2,
} from "lucide-react";
import type { AccountCollectionDTO } from "@shared/types";
import { useCollections } from "./CollectionProvider";

function getInitials(name: string): string {
  const parts = (name || "PL").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name || "PL").slice(0, 2).toUpperCase();
}

function PlatformDots({ col }: { col: AccountCollectionDTO }) {
  const dots = [
    { key: "FB", on: col.platforms.facebook.configured, color: "bg-sky-400" },
    { key: "IG", on: col.platforms.instagram.configured, color: "bg-pink-400" },
    { key: "YT", on: col.platforms.youtube.configured, color: "bg-rose-400" },
  ];
  return (
    <span className="inline-flex items-center gap-1" title="Connected: FB · IG · YT">
      {dots.map((d) => (
        <span
          key={d.key}
          title={`${d.key}: ${d.on ? "Connected" : "Not connected"}`}
          className={`h-1.5 w-1.5 rounded-full ${
            d.on ? d.color : "bg-[var(--border-strong,rgba(148,163,184,0.3))]"
          }`}
        />
      ))}
    </span>
  );
}

export function AccountCollectionSwitcher({
  compact = false,
  onSelect,
}: {
  compact?: boolean;
  onSelect?: () => void;
}) {
  const {
    collections,
    activeCollection,
    loading,
    switchCollection,
    openCreateModal,
    openEditModal,
  } = useCollections();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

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
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  if (loading && !activeCollection) {
    return (
      <div className="h-9 w-36 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70" />
    );
  }

  if (!activeCollection) {
    return (
      <button
        type="button"
        onClick={() => openCreateModal()}
        className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-3 text-xs font-semibold text-indigo-400 transition hover:bg-indigo-500/20"
      >
        <Plus className="h-3.5 w-3.5" />
        Add Account
      </button>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex h-9 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 text-left transition hover:border-indigo-500/45 hover:bg-[var(--bg-subtle)] ${
          compact ? "h-auto w-full justify-between py-2" : "max-w-[230px]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white shadow-sm"
            style={{ backgroundColor: activeCollection.color || "#6366f1" }}
          >
            {getInitials(activeCollection.name)}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {activeCollection.name}
              </span>
              {activeCollection.stats.autoPilotEnabled ? (
                <span
                  title="Auto-Pilot ON for this collection"
                  className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400"
                />
              ) : null}
            </span>
            <span className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
              <PlatformDots col={activeCollection} />
              <span className="truncate">
                {collections.length} {collections.length === 1 ? "account" : "accounts"}
              </span>
            </span>
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className={`absolute z-50 mt-2 w-80 max-w-[92vw] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 shadow-2xl backdrop-blur-2xl ${
              compact ? "left-0 right-0 w-auto" : "left-0"
            }`}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Account Collections ({collections.length})
                </p>
                <p className="text-[10px] text-[var(--text-muted)]">
                  Each collection is 100% isolated
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openCreateModal();
                }}
                className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
              >
                <Plus className="h-3 w-3" />
                New
              </button>
            </div>

            <div className="max-h-72 space-y-1 overflow-y-auto p-2" role="listbox">
              {collections.map((col) => {
                const isSelected = col._id === activeCollection._id;
                return (
                  <div
                    key={col._id}
                    className={`group flex items-center gap-2 rounded-xl p-2 transition ${
                      isSelected
                        ? "bg-indigo-500/12 ring-1 ring-indigo-500/30"
                        : "hover:bg-[var(--bg-subtle)]/80"
                    }`}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        switchCollection(col._id);
                        setOpen(false);
                        onSelect?.();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white shadow-sm"
                        style={{ backgroundColor: col.color || "#6366f1" }}
                      >
                        {getInitials(col.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {col.name}
                          </span>
                          {col.isDefault ? (
                            <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-[var(--text-muted)]">
                              Main
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                          <span
                            className={`rounded px-1 py-0.2 font-semibold ${
                              col.platforms.facebook.configured
                                ? "bg-sky-500/15 text-sky-400"
                                : "bg-[var(--bg-subtle)] opacity-60"
                            }`}
                          >
                            FB
                          </span>
                          <span
                            className={`rounded px-1 py-0.2 font-semibold ${
                              col.platforms.instagram.configured
                                ? "bg-pink-500/15 text-pink-400"
                                : "bg-[var(--bg-subtle)] opacity-60"
                            }`}
                          >
                            IG
                          </span>
                          <span
                            className={`rounded px-1 py-0.2 font-semibold ${
                              col.platforms.youtube.configured
                                ? "bg-rose-500/15 text-rose-400"
                                : "bg-[var(--bg-subtle)] opacity-60"
                            }`}
                          >
                            YT
                          </span>
                          <span>· {col.stats.totalPosts} posts</span>
                          {col.stats.autoPilotEnabled ? (
                            <span className="font-semibold text-emerald-400">
                              · Auto ON
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {isSelected ? (
                        <Check className="h-4 w-4 shrink-0 text-indigo-400" />
                      ) : null}
                    </button>

                    <button
                      type="button"
                      title={`Edit ${col.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(false);
                        openEditModal(col);
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] opacity-70 transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] hover:opacity-100"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-3 py-2">
              <Link
                href="/collections"
                onClick={() => {
                  setOpen(false);
                  onSelect?.();
                }}
                className="flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:underline"
              >
                <Layers className="h-3.5 w-3.5" />
                Manage All Collections
              </Link>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openCreateModal();
                }}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                + Add Combination
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
