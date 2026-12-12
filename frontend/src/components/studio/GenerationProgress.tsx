"use client";

import React from "react";
import { motion } from "framer-motion";
import { Check, Film, Loader2, Mic, Sparkles } from "lucide-react";

export interface MasterPipelineProgressProps {
  activeStep: number; // 0..5 (5 = all complete)
  progressPct: number; // 0..100
  statusLabel: string;
  includeImage: boolean;
  includeVideo: boolean;
}

const ALL_STAGES = [
  { id: "memory", label: "1. Uniqueness Check" },
  { id: "script", label: "2. Script & Prompts" },
  { id: "images", label: "3. 5× CF 9:16 Images" },
  { id: "audio", label: "4. Synced Voice Audio" },
  { id: "video", label: "5. 9:16 Reel Video" },
] as const;

export function GenerationProgress({
  activeStep,
  progressPct,
  statusLabel,
  includeImage,
  includeVideo,
}: MasterPipelineProgressProps) {
  const visibleStages = !includeImage
    ? ALL_STAGES.slice(0, 2)
    : !includeVideo
      ? ALL_STAGES.slice(0, 3)
      : ALL_STAGES;

  const isAllDone = activeStep >= visibleStages.length;

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-3 rounded-2xl border border-indigo-500/30 bg-[var(--bg-surface)] p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isAllDone ? (
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
              <Check className="h-3.5 w-3.5" />
            </div>
          ) : (
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          )}
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {statusLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          {includeVideo ? (
            <span className="hidden items-center gap-1 rounded-full bg-indigo-500/12 px-2 py-0.5 font-medium text-indigo-400 sm:inline-flex">
              <Film className="h-3 w-3" />
              <Mic className="h-3 w-3" />
              5 Images + Audio + Video
            </span>
          ) : (
            <span className="hidden items-center gap-1 rounded-full bg-indigo-500/12 px-2 py-0.5 font-medium text-indigo-400 sm:inline-flex">
              <Sparkles className="h-3 w-3" />
              PulseCraft AI Pipeline
            </span>
          )}
          <span className="font-mono text-xs font-bold text-indigo-400">
            {Math.min(100, Math.max(0, Math.round(progressPct)))}%
          </span>
        </div>
      </div>

      {/* Smooth Master Progress Bar */}
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isAllDone
              ? "bg-emerald-500"
              : "bg-gradient-to-r from-indigo-500 via-violet-500 to-amber-500"
          }`}
          style={{ width: `${Math.min(100, Math.max(5, progressPct))}%` }}
        />
      </div>

      {/* Responsive Stage Pills */}
      <div
        className={`grid gap-1.5 text-center text-[10px] font-semibold sm:text-[11px] ${
          visibleStages.length === 5
            ? "grid-cols-2 sm:grid-cols-5"
            : visibleStages.length === 3
              ? "grid-cols-3"
              : "grid-cols-2"
        }`}
      >
        {visibleStages.map((stage, idx) => {
          const done = idx < activeStep || isAllDone;
          const current = idx === activeStep && !isAllDone;
          return (
            <div
              key={stage.id}
              className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 transition ${
                current
                  ? "border-indigo-500 bg-indigo-500/15 text-indigo-400"
                  : done
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 text-[var(--text-muted)]"
              }`}
            >
              {done ? (
                <Check className="h-3 w-3 shrink-0" />
              ) : current ? (
                <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
              ) : null}
              <span className="truncate">{stage.label}</span>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
