"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Clock, Trash2 } from "lucide-react";
import type { AgentRunLogDTO } from "@shared/types";

interface AgentRunLogsProps {
  logs: AgentRunLogDTO[];
  onDeleteLog?: (id: string) => Promise<void>;
  onClearLogs?: () => Promise<void>;
}

export function AgentRunLogs({
  logs,
  onDeleteLog,
  onClearLogs,
}: AgentRunLogsProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-semibold sm:text-base">
            Live Agent Run Logs
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Observable timeline of manual and scheduled agent sweeps.
          </p>
        </div>
        {logs.length > 0 && onClearLogs ? (
          <button
            type="button"
            onClick={() => void onClearLogs()}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All Logs
          </button>
        ) : null}
      </div>

      {logs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 p-6 text-center text-xs text-[var(--text-muted)]">
          No agent runs recorded yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {logs.map((run) => {
            const isOpen = expandedId === run._id;
            return (
              <div
                key={run._id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : run._id)}
                  className="flex min-h-[52px] w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        run.status === "completed"
                          ? "bg-emerald-500/15 text-emerald-500"
                          : run.status === "running"
                            ? "bg-indigo-500/15 text-indigo-400"
                            : run.status === "partial_error"
                              ? "bg-amber-500/15 text-amber-500"
                              : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {run.status}
                    </span>
                    <span className="text-xs font-medium capitalize text-[var(--text-primary)]">
                      {run.triggerType} run
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      <Clock className="h-3 w-3" />
                      {new Date(run.startedAt).toLocaleString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                    <span>Scanned: {run.sourcesScanned}</span>
                    <span>New: {run.newPostsFound}</span>
                    <span>Skipped: {run.postsSkippedNoise}</span>
                    <span>Generated: {run.postsGenerated}</span>
                    <span>Published: {run.postsAutoPublished}</span>
                    {onDeleteLog ? (
                      <span
                        role="button"
                        tabIndex={0}
                        title="Delete run log"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteLog(run._id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            void onDeleteLog(run._id);
                          }
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-rose-400 transition hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </span>
                    ) : null}
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </div>
                </button>

                {isOpen ? (
                  <div className="space-y-1 border-t border-[var(--border-subtle)] px-3.5 py-3 font-mono text-[11px]">
                    {(run.logs || []).map((entry, idx) => (
                      <div
                        key={idx}
                        className={
                          entry.level === "error"
                            ? "text-rose-400"
                            : entry.level === "warn"
                              ? "text-amber-400"
                              : "text-[var(--text-secondary)]"
                        }
                      >
                        <span className="opacity-60">
                          [{new Date(entry.timestamp).toLocaleTimeString()}]{" "}
                        </span>
                        {entry.message}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
