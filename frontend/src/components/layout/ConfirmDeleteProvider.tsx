"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Loader2, ShieldAlert, Trash2, X } from "lucide-react";

export interface ConfirmDeleteOptions {
  title: string;
  description: string;
  itemLabel?: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => Promise<void> | void;
}

interface ConfirmDeleteContextValue {
  confirmDelete: (opts: ConfirmDeleteOptions) => void;
}

const ConfirmDeleteContext = createContext<ConfirmDeleteContextValue>({
  confirmDelete: () => {},
});

export function ConfirmDeleteProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [options, setOptions] = useState<ConfirmDeleteOptions | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmDelete = useCallback((opts: ConfirmDeleteOptions) => {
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
    <ConfirmDeleteContext.Provider value={{ confirmDelete }}>
      {children}

      <AnimatePresence>
        {options ? (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-title"
          >
            {/* Blurred Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={handleClose}
              className="fixed inset-0 bg-black/70 backdrop-blur-md"
            />

            {/* Modern Glassmorphic Dialog Card */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-rose-500/25 bg-[var(--bg-surface)]/95 shadow-[0_24px_80px_-12px_rgba(244,63,94,0.28)] backdrop-blur-2xl"
            >
              {/* Top Ambient Crimson Glow */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_80%_70%_at_50%_-10%,rgba(244,63,94,0.24),transparent)]"
              />

              <div className="relative p-5 sm:p-6">
                {/* Header Row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-rose-500/30 bg-gradient-to-br from-rose-500/20 to-red-600/15 text-rose-400 shadow-inner">
                      <Trash2 className="h-5 w-5" />
                      <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-white shadow">
                        <AlertTriangle className="h-2.5 w-2.5" />
                      </span>
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-400">
                        <ShieldAlert className="h-3 w-3" />
                        Permanent Delete
                      </span>
                      <h3
                        id="confirm-delete-title"
                        className="mt-1 font-display text-base font-bold tracking-tight text-[var(--text-primary)] sm:text-lg"
                      >
                        {options.title}
                      </h3>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleClose}
                    aria-label="Cancel deletion"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Description */}
                <p className="mt-3.5 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
                  {options.description}
                </p>

                {/* Target Preview Box */}
                {options.itemLabel ? (
                  <div className="mt-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3.5 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Selected Item
                    </p>
                    <p className="mt-0.5 line-clamp-2 break-words text-xs font-semibold text-[var(--text-primary)]">
                      {options.itemLabel}
                    </p>
                  </div>
                ) : null}

                {/* Cascade Details */}
                {options.details && options.details.length > 0 ? (
                  <ul className="mt-3.5 space-y-1.5 rounded-2xl border border-rose-500/15 bg-rose-500/5 px-3.5 py-3 text-[11px] text-[var(--text-secondary)]">
                    {options.details.map((detail, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />
                        <span>{detail}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {/* Action Footer */}
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleClose}
                    className="flex min-h-[42px] items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-4 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                  >
                    {options.cancelLabel || "Cancel"}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirm()}
                    className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 px-5 text-xs font-semibold text-white shadow-lg shadow-rose-600/25 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Deleting from DB...
                      </>
                    ) : (
                      <>
                        <Trash2 className="h-3.5 w-3.5" />
                        {options.confirmLabel || "Delete Permanently"}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </ConfirmDeleteContext.Provider>
  );
}

export function useConfirmDelete() {
  return useContext(ConfirmDeleteContext);
}
