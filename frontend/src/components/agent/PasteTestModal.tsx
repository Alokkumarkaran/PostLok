"use client";

import React, { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { WATCHLIST_PLATFORMS, type WatchlistPlatform } from "@shared/constants";

interface PasteTestModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    sourceName: string;
    platform: WatchlistPlatform;
    text: string;
    originalUrl?: string;
  }) => Promise<void>;
}

export function PasteTestModal({ open, onClose, onSubmit }: PasteTestModalProps) {
  const [sourceName, setSourceName] = useState("Competitor Benchmark");
  const [platform, setPlatform] = useState<WatchlistPlatform>("facebook");
  const [originalUrl, setOriginalUrl] = useState("");
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);

  if (!open) return null;

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !originalUrl.trim()) return;
    setRunning(true);
    try {
      await onSubmit({
        sourceName: sourceName.trim() || "Pasted Competitor Post",
        platform,
        text: text.trim(),
        originalUrl: originalUrl.trim() || undefined,
      });
      setText("");
      setOriginalUrl("");
      onClose();
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-4">
      <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xl sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold">
              Test Agent with Pasted Post
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Runs full Stage 2 Triage → Stage 3 Anti-Repetition Rewrite → Stage 4 Visual Studio immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleRun} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Source Label
              </label>
              <input
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Origin Platform
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as WatchlistPlatform)}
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
              Specific Post / Video URL (100% Free Auto-Extract: YouTube, X, Reddit, Bluesky)
            </label>
            <input
              value={originalUrl}
              onChange={(e) => setOriginalUrl(e.target.value)}
              placeholder="https://youtube.com/watch?v=... or https://x.com/.../status/..."
              className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              Original Post Content (optional if URL provided above)
            </label>
            <textarea
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Leave blank to auto-fetch from the URL above, or paste any post text directly..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3 text-sm leading-relaxed outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={running || (!text.trim() && !originalUrl.trim())}
              className="flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {running ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {running ? "Running Pipeline..." : "Analyze & Rewrite"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
