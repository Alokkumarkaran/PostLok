"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Calendar,
  CheckCircle2,
  Eye,
  Loader2,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import type { PublishTargetPlatform } from "@shared/constants";

export interface ConfirmPublishOptions {
  title?: string;
  description?: string;
  platforms: PublishTargetPlatform[];
  hookLine?: string;
  youtubeTitle?: string;
  mediaLabel: string;
  scheduledFor?: string;
  confirmLabel?: string;
  onReviewPreview?: () => void;
  onConfirm: () => Promise<void> | void;
}

interface ConfirmPublishContextValue {
  confirmPublish: (opts: ConfirmPublishOptions) => void;
}

const ConfirmPublishContext = createContext<ConfirmPublishContextValue>({
  confirmPublish: () => {},
});

export function ConfirmPublishProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { activeCollection, openEditModal } = useCollections();
  const [options, setOptions] = useState<ConfirmPublishOptions | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmPublish = useCallback((opts: ConfirmPublishOptions) => {
    setBusy(false);
    setOptions(opts);
  }, []);

  const handleClose = useCallback(() => {
    if (busy) return;
    setOptions(null);
  }, [busy]);

  useEffect(() => {
    if (!options) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        setOptions(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [options, busy]);

  const handleConfirm = async () => {
    if (!options || busy) return;
    setBusy(true);
    try {
      await options.onConfirm();
      setOptions(null);
    } catch {
      // Caller handles error toast; keep modal dismissible
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmPublishContext.Provider value={{ confirmPublish }}>
      {children}

      <AnimatePresence>
        {options ? (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-publish-title"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={handleClose}
              className="fixed inset-0 bg-black/70 backdrop-blur-md"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="relative z-10 w-full max-w-lg overflow-hidden rounded-3xl border border-emerald-500/25 bg-[var(--bg-surface)]/95 shadow-[0_24px_80px_-12px_rgba(16,185,129,0.24)] backdrop-blur-2xl"
            >
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_80%_70%_at_50%_-10%,rgba(16,185,129,0.20),transparent)]"
              />

              <div className="relative p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/20 to-teal-600/15 text-emerald-400">
                      {options.scheduledFor ? (
                        <Calendar className="h-5 w-5" />
                      ) : (
                        <ShieldCheck className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                        Review &amp; Confirm
                      </span>
                      <h3
                        id="confirm-publish-title"
                        className="mt-1 font-display text-base font-bold tracking-tight text-[var(--text-primary)] sm:text-lg"
                      >
                        {options.title ||
                          (options.scheduledFor
                            ? "Confirm Scheduled Post"
                            : "Confirm Manual Publish")}
                      </h3>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleClose}
                    aria-label="Cancel publish"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
                  {options.description ||
                    "Review your target account, platforms, and hook below. Nothing goes live until you confirm."}
                </p>

                <div className="mt-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-3.5 py-2.5">
                    <span className="text-[var(--text-muted)]">
                      Target Collection
                    </span>
                    <span className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor: activeCollection?.color || "#6366f1",
                        }}
                      />
                      {activeCollection?.name || "Main Account"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-3.5 py-2.5">
                    <span className="text-[var(--text-muted)]">Content Type</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {options.mediaLabel}
                    </span>
                  </div>

                  {options.scheduledFor ? (
                    <div className="flex items-center justify-between rounded-2xl border border-indigo-500/25 bg-indigo-500/10 px-3.5 py-2.5">
                      <span className="text-indigo-300">Scheduled For</span>
                      <span className="font-semibold text-indigo-200">
                        {new Date(options.scheduledFor).toLocaleString()}
                      </span>
                    </div>
                  ) : null}

                  <div className="space-y-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 p-3.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Publishing To ({options.platforms.length})
                    </p>
                    {options.platforms.map((plat) => {
                      const ok =
                        plat === "facebook"
                          ? activeCollection?.platforms.facebook.configured
                          : plat === "instagram"
                            ? activeCollection?.platforms.instagram.configured
                            : activeCollection?.platforms.youtube.configured;
                      return (
                        <div
                          key={plat}
                          className="flex items-center justify-between"
                        >
                          <span className="font-semibold capitalize text-[var(--text-primary)]">
                            {plat}
                          </span>
                          {ok ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Connected
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setOptions(null);
                                if (activeCollection) {
                                  openEditModal(activeCollection);
                                }
                              }}
                              className="font-semibold text-amber-400 underline"
                            >
                              Missing API — Configure
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {options.hookLine ? (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Hook Preview
                      </p>
                      <p className="mt-1 line-clamp-2 break-words font-medium text-[var(--text-primary)]">
                        {options.hookLine}
                      </p>
                      {options.platforms.includes("youtube") &&
                      options.youtubeTitle ? (
                        <p className="mt-1.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                          YT: {options.youtubeTitle}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                  {options.onReviewPreview ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const reviewFn = options.onReviewPreview;
                        setOptions(null);
                        reviewFn?.();
                      }}
                      className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 text-xs font-semibold text-indigo-400 transition hover:bg-indigo-500/20 disabled:opacity-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Review Preview
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex flex-1 items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleClose}
                      className="min-h-[42px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-4 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      disabled={busy || options.platforms.length === 0}
                      onClick={() => void handleConfirm()}
                      className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 text-xs font-semibold text-white shadow-lg shadow-emerald-600/25 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {options.scheduledFor
                            ? "Scheduling..."
                            : "Publishing..."}
                        </>
                      ) : (
                        <>
                          {options.scheduledFor ? (
                            <Calendar className="h-3.5 w-3.5" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          {options.confirmLabel ||
                            (options.scheduledFor
                              ? "Yes, Schedule Post"
                              : "Yes, Publish Now")}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </ConfirmPublishContext.Provider>
  );
}

export function useConfirmPublish() {
  return useContext(ConfirmPublishContext);
}
