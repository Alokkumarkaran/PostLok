"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Loader2,
  RotateCcw,
  Sparkles,
  Workflow,
  X,
  XCircle,
} from "lucide-react";

export type WorkflowNodeStatus =
  | "pending"
  | "running"
  | "completed"
  | "warning"
  | "error";

export interface WorkflowNodeItem {
  id: string;
  stepNumber: number;
  title: string;
  subtitle?: string;
  ioLabel?: string;
  metric?: string;
  edgeLabel?: string;
  status: WorkflowNodeStatus;
  detail?: string;
  error?: string;
  warning?: string;
  icon?: React.ComponentType<{ className?: string }>;
}

export interface WorkflowLiveLogItem {
  timestamp?: string;
  level: "info" | "warn" | "error";
  message: string;
}

export interface WorkflowPipelineProps {
  title?: string;
  badgeLabel?: string;
  progressPct: number;
  statusLabel: string;
  nodes: WorkflowNodeItem[];
  isRunning: boolean;
  hasError?: boolean;
  hasPartialError?: boolean;
  errorMessage?: string;
  liveLogs?: WorkflowLiveLogItem[];
  compact?: boolean;
  onRetry?: () => void;
  onDismiss?: () => void;
}

function getDefaultInspectedNodeId(nodes: WorkflowNodeItem[]): string {
  const errNode = nodes.find((n) => n.status === "error");
  if (errNode) return errNode.id;
  const runNode = nodes.find((n) => n.status === "running");
  if (runNode) return runNode.id;
  const warnNode = nodes.find((n) => n.status === "warning");
  if (warnNode) return warnNode.id;
  const lastDone = [...nodes].reverse().find((n) => n.status === "completed");
  return lastDone?.id || nodes[0]?.id || "";
}

/**
 * Interactive n8n-style live node workflow mapper:
 * - Shows each stage as an input/output port node connected by animated flow cables
 * - Highlights warnings & errors directly on the exact failing node with diagnostic inspector
 */
export function WorkflowPipeline({
  title = "Live Automation & Media Flow",
  badgeLabel,
  progressPct,
  statusLabel,
  nodes,
  isRunning,
  hasError = false,
  hasPartialError = false,
  errorMessage,
  liveLogs,
  compact = false,
  onRetry,
  onDismiss,
}: WorkflowPipelineProps) {
  const [manualNodeId, setManualNodeId] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.round((Date.now() - start) / 100) / 10);
    }, 200);
    return () => {
      clearInterval(timer);
      setElapsedSec(0);
    };
  }, [isRunning]);

  const errorNode = nodes.find((n) => n.status === "error");
  const warningNode = nodes.find((n) => n.status === "warning");
  const allCompleted =
    !isRunning &&
    !hasError &&
    !errorNode &&
    nodes.length > 0 &&
    nodes.every((n) => n.status === "completed" || n.status === "warning");

  const inspectedNodeId = useMemo(() => {
    if (manualNodeId && nodes.some((n) => n.id === manualNodeId)) {
      // Auto-focus error node immediately if an error appeared while inspecting another node
      if (errorNode && !isRunning) return errorNode.id;
      return manualNodeId;
    }
    return getDefaultInspectedNodeId(nodes);
  }, [manualNodeId, nodes, errorNode, isRunning]);

  const inspectedIdx = Math.max(
    0,
    nodes.findIndex((n) => n.id === inspectedNodeId)
  );
  const inspectedNode = nodes[inspectedIdx];
  const prevNode = inspectedIdx > 0 ? nodes[inspectedIdx - 1] : null;
  const nextNode =
    inspectedIdx < nodes.length - 1 ? nodes[inspectedIdx + 1] : null;

  const clampedPct = Math.min(100, Math.max(0, Math.round(progressPct)));
  const resolvedErrorBanner =
    errorNode?.error || errorMessage || (hasError ? statusLabel : "");

  if (compact) {
    return (
      <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5">
            {hasError || errorNode ? (
              <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            ) : allCompleted ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
            )}
            <span className="truncate font-semibold text-[var(--text-primary)]">
              {statusLabel}
            </span>
          </div>
          <span
            className={`shrink-0 font-mono text-[11px] font-bold ${
              hasError || errorNode
                ? "text-rose-400"
                : allCompleted
                  ? "text-emerald-400"
                  : "text-indigo-400"
            }`}
          >
            {clampedPct}%
          </span>
        </div>

        {/* Mini connected nodes strip */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {nodes.map((node, idx) => {
            const isLast = idx === nodes.length - 1;
            const dotClass =
              node.status === "error"
                ? "border-rose-500/60 bg-rose-500/15 text-rose-300"
                : node.status === "warning"
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                  : node.status === "running"
                    ? "border-indigo-500 bg-indigo-500/20 text-indigo-300"
                    : node.status === "completed"
                      ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-300"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]";

            return (
              <React.Fragment key={node.id}>
                <div
                  title={node.error || node.detail || node.title}
                  className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold ${dotClass}`}
                >
                  {node.status === "running" ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : node.status === "completed" ? (
                    <Check className="h-2.5 w-2.5" />
                  ) : node.status === "error" ? (
                    <XCircle className="h-2.5 w-2.5" />
                  ) : node.status === "warning" ? (
                    <AlertTriangle className="h-2.5 w-2.5" />
                  ) : null}
                  <span>{node.title}</span>
                </div>
                {!isLast ? (
                  <div
                    className={`h-[2px] min-w-[12px] flex-1 rounded-full ${
                      node.status === "completed"
                        ? "bg-emerald-500/55"
                        : node.status === "error"
                          ? "bg-rose-500/60"
                          : "bg-[var(--border-subtle)]"
                    }`}
                  />
                ) : null}
              </React.Fragment>
            );
          })}
        </div>

        {resolvedErrorBanner ? (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300">
            {resolvedErrorBanner}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`overflow-hidden rounded-2xl border shadow-lg ${
        hasError || errorNode
          ? "border-rose-500/45 bg-[var(--bg-surface)]"
          : warningNode && allCompleted
            ? "border-amber-500/40 bg-[var(--bg-surface)]"
            : allCompleted
              ? "border-emerald-500/40 bg-[var(--bg-surface)]"
              : "border-indigo-500/35 bg-[var(--bg-surface)]"
      }`}
    >
      {/* Top Pipeline Header + Master Progress Track */}
      <div className="space-y-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border ${
                hasError || errorNode
                  ? "border-rose-500/40 bg-rose-500/15 text-rose-400"
                  : allCompleted
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                    : "border-indigo-500/40 bg-indigo-500/15 text-indigo-400"
              }`}
            >
              {hasError || errorNode ? (
                <XCircle className="h-4 w-4" />
              ) : allCompleted ? (
                <Check className="h-4 w-4" />
              ) : isRunning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Workflow className="h-4 w-4" />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold tracking-tight text-[var(--text-primary)]">
                  {title}
                </span>
                {badgeLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                    <Sparkles className="h-2.5 w-2.5 text-indigo-400" />
                    {badgeLabel}
                  </span>
                ) : null}
                {isRunning ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-400" />
                    Live Mapping
                  </span>
                ) : hasError || errorNode ? (
                  <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-400">
                    {hasPartialError
                      ? `Error at Step ${errorNode?.stepNumber || 1}`
                      : `Failed at Step ${errorNode?.stepNumber || 1}`}
                  </span>
                ) : warningNode ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                    Done with Warning
                  </span>
                ) : allCompleted ? (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                    All Nodes Synced
                  </span>
                ) : null}
              </div>
              <p className="truncate text-[11px] text-[var(--text-secondary)]">
                {statusLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isRunning && elapsedSec > 0 ? (
              <span className="hidden items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2 py-1 font-mono text-[10px] text-[var(--text-muted)] sm:inline-flex">
                <Clock className="h-3 w-3" />
                {elapsedSec.toFixed(1)}s
              </span>
            ) : null}
            <span
              className={`rounded-lg px-2 py-1 font-mono text-xs font-bold ${
                hasError || errorNode
                  ? "bg-rose-500/15 text-rose-400"
                  : allCompleted
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-indigo-500/15 text-indigo-400"
              }`}
            >
              {clampedPct}%
            </span>

            {onRetry && (hasError || errorNode) && !isRunning ? (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-[11px] font-semibold text-white transition hover:bg-rose-500"
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            ) : null}

            {onDismiss && !isRunning ? (
              <button
                type="button"
                onClick={onDismiss}
                title="Dismiss workflow view"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Continuous Execution Bar */}
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--border-subtle)]/70">
          <motion.div
            initial={false}
            animate={{
              width: `${hasError || errorNode ? Math.max(8, clampedPct) : Math.max(4, clampedPct)}%`,
            }}
            transition={{ duration: 0.4, ease: "easeOut" }}
            className={`relative h-full overflow-hidden rounded-full ${
              hasError || errorNode
                ? "bg-gradient-to-r from-rose-500 via-red-500 to-orange-500 shadow-[0_0_12px_rgba(244,63,94,0.45)]"
                : warningNode && allCompleted
                  ? "bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400"
                  : allCompleted
                    ? "bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400 shadow-[0_0_12px_rgba(16,185,129,0.4)]"
                    : "bg-gradient-to-r from-indigo-500 via-violet-500 to-amber-400 shadow-[0_0_12px_rgba(99,102,241,0.45)]"
            }`}
          >
            {isRunning && !hasError && !errorNode ? (
              <motion.div
                animate={{ x: ["-100%", "220%"] }}
                transition={{
                  repeat: Infinity,
                  duration: 1.35,
                  ease: "easeInOut",
                }}
                className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent"
              />
            ) : null}
          </motion.div>
        </div>
      </div>

      {/* n8n Dotted Workflow Canvas + Interactive Mapped Nodes */}
      <div
        className="relative overflow-x-auto px-4 py-4"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(148, 163, 184, 0.16) 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}
      >
        <div className="flex min-w-max items-center gap-1 sm:min-w-0 sm:justify-between">
          {nodes.map((node, idx) => {
            const isLast = idx === nodes.length - 1;
            const nextStatus = !isLast ? nodes[idx + 1].status : "pending";
            const Icon = node.icon;
            const isSelected = node.id === inspectedNodeId;

            const isError = node.status === "error";
            const isWarning = node.status === "warning";
            const isActive = node.status === "running";
            const isDone = node.status === "completed";

            const cardBorder = isError
              ? "border-rose-500 bg-rose-500/10 shadow-md shadow-rose-500/15"
              : isWarning
                ? "border-amber-500/70 bg-amber-500/10 shadow-sm"
                : isActive
                  ? "border-indigo-500 bg-indigo-500/12 shadow-md shadow-indigo-500/20"
                  : isDone
                    ? "border-emerald-500/45 bg-[var(--bg-surface)]/95"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/75 opacity-70";

            const portOutColor = isError
              ? "bg-rose-500 ring-rose-500/30"
              : isWarning
                ? "bg-amber-400 ring-amber-400/30"
                : isDone
                  ? "bg-emerald-400 ring-emerald-400/30"
                  : isActive
                    ? "bg-indigo-400 ring-indigo-400/40"
                    : "bg-[var(--border-subtle)]";

            const cableColor = isError || nextStatus === "error"
              ? "bg-rose-500/65"
              : isDone && nextStatus === "running"
                ? "bg-gradient-to-r from-emerald-400 via-indigo-400 to-indigo-500"
                : isDone && (nextStatus === "completed" || nextStatus === "warning")
                  ? "bg-emerald-500/65"
                  : "bg-[var(--border-subtle)]";

            return (
              <React.Fragment key={node.id}>
                {/* Interactive Node Card */}
                <button
                  type="button"
                  onClick={() => setManualNodeId(node.id)}
                  className={`group relative flex min-w-[142px] max-w-[185px] flex-1 flex-col rounded-xl border p-2.5 text-left transition hover:-translate-y-0.5 ${cardBorder} ${
                    isSelected
                      ? "ring-2 ring-indigo-400/60 ring-offset-1 ring-offset-[var(--bg-surface)]"
                      : ""
                  }`}
                >
                  {/* n8n Left Input Port */}
                  {idx > 0 ? (
                    <span
                      className={`absolute -left-1.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[var(--bg-surface)] ${
                        isError
                          ? "bg-rose-500"
                          : isDone || isActive || isWarning
                            ? "bg-emerald-400"
                            : "bg-[var(--border-subtle)]"
                      }`}
                    />
                  ) : null}

                  {/* n8n Right Output Port */}
                  {!isLast ? (
                    <span
                      className={`absolute -right-1.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[var(--bg-surface)] ring-2 ${portOutColor}`}
                    />
                  ) : null}

                  <div className="mb-1.5 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold ${
                          isError
                            ? "bg-rose-500/20 text-rose-400"
                            : isWarning
                              ? "bg-amber-500/20 text-amber-400"
                              : isActive
                                ? "bg-indigo-500/25 text-indigo-400"
                                : isDone
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        {Icon ? <Icon className="h-3 w-3" /> : node.stepNumber}
                      </span>
                      <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Step {node.stepNumber}
                      </span>
                    </div>

                    {isError ? (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    ) : isWarning ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : isActive ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
                    ) : isDone ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-[var(--border-subtle)]" />
                    )}
                  </div>

                  <p className="truncate text-[11px] font-bold text-[var(--text-primary)]">
                    {node.title}
                  </p>

                  <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                    {isError
                      ? node.error || "Node failed"
                      : isWarning
                        ? node.warning || "Partial fallback"
                        : node.detail || node.subtitle || "Waiting..."}
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {node.ioLabel ? (
                      <span className="inline-block truncate rounded bg-[var(--bg-subtle)]/80 px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-secondary)]">
                        {node.ioLabel}
                      </span>
                    ) : null}
                    {node.metric ? (
                      <span
                        className={`inline-flex items-center gap-1 truncate rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                          isError
                            ? "bg-rose-500/15 text-rose-300"
                            : node.status === "running"
                              ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/30"
                              : isDone
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        {node.status === "running" ? (
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-400" />
                        ) : null}
                        {node.metric}
                      </span>
                    ) : null}
                  </div>

                  {node.status === "running" ? (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] overflow-hidden rounded-b-xl bg-indigo-500/15">
                      <motion.div
                        animate={{ x: ["-100%", "200%"] }}
                        transition={{
                          repeat: Infinity,
                          duration: 1.25,
                          ease: "easeInOut",
                        }}
                        className="h-full w-1/2 bg-gradient-to-r from-transparent via-indigo-400 to-amber-300"
                      />
                    </div>
                  ) : null}
                </button>

                {/* Animated n8n SVG Connector Cable Between Nodes */}
                {!isLast ? (
                  <div className="relative flex w-10 shrink-0 items-center justify-center sm:w-12">
                    <div
                      className={`pointer-events-none absolute inset-x-1 h-[1.5px] rounded-full opacity-25 ${cableColor}`}
                    />
                    <svg
                      viewBox="0 0 48 28"
                      className="h-7 w-full overflow-visible"
                      aria-hidden="true"
                    >
                      <path
                        d="M 1 14 C 15 14, 33 14, 45 14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        className={
                          isError || nextStatus === "error"
                            ? "text-rose-500/45"
                            : isDone
                              ? "text-emerald-500/45"
                              : node.status === "running"
                                ? "text-indigo-500/45"
                                : "text-[var(--border-subtle)]"
                        }
                      />
                      {isDone || nextStatus === "running" || node.status === "running" ? (
                        <motion.path
                          d="M 1 14 C 15 14, 33 14, 45 14"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeDasharray="4 6"
                          animate={{ strokeDashoffset: [20, 0] }}
                          transition={{
                            repeat: Infinity,
                            duration: nextStatus === "running" ? 0.75 : 1.35,
                            ease: "linear",
                          }}
                          className={
                            isError || nextStatus === "error"
                              ? "text-rose-400"
                              : nextStatus === "running"
                                ? "text-amber-400"
                                : isDone
                                  ? "text-emerald-400"
                                  : "text-indigo-400"
                          }
                        />
                      ) : null}
                    </svg>

                    {isDone && nextStatus === "running" ? (
                      <motion.span
                        animate={{ x: [-16, 16], opacity: [0.35, 1, 0.35] }}
                        transition={{
                          repeat: Infinity,
                          duration: 0.85,
                          ease: "easeInOut",
                        }}
                        className="pointer-events-none absolute h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.95)]"
                      />
                    ) : null}

                    {node.edgeLabel ? (
                      <span
                        className={`pointer-events-none absolute -top-2.5 rounded border px-1 py-px font-mono text-[8px] font-semibold leading-none tracking-tight backdrop-blur-sm ${
                          isError || nextStatus === "error"
                            ? "border-rose-500/40 bg-rose-950/80 text-rose-300"
                            : nextStatus === "running"
                              ? "border-amber-400/50 bg-[var(--bg-elevated)] text-amber-300 shadow-sm"
                              : isDone
                                ? "border-emerald-500/40 bg-[var(--bg-elevated)] text-emerald-300"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                        }`}
                      >
                        {node.edgeLabel}
                      </span>
                    ) : null}

                    {nextStatus === "error" || isError ? (
                      <span className="absolute -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-rose-500/60 bg-[var(--bg-surface)] text-[9px] font-bold text-rose-400">
                        !
                      </span>
                    ) : (
                      <ArrowRight
                        className={`absolute -right-1 h-3 w-3 ${
                          isDone
                            ? "text-emerald-400"
                            : nextStatus === "running"
                              ? "text-amber-400"
                              : "text-[var(--text-muted)]/60"
                        }`}
                      />
                    )}
                  </div>
                ) : null}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Interactive Node Inspector + Live Activity Feed Drawer */}
      <PipelineInspectorDrawer
        inspectedNode={inspectedNode}
        prevNode={prevNode}
        nextNode={nextNode}
        statusLabel={statusLabel}
        progressPct={clampedPct}
        isRunning={isRunning}
        hasError={Boolean(hasError || errorNode)}
        resolvedErrorBanner={resolvedErrorBanner}
        liveLogs={liveLogs}
      />
    </motion.div>
  );
}

interface TimelineEntry {
  id: string;
  elapsed: string;
  text: string;
  tone: "active" | "done" | "warn" | "error";
}

function PipelineInspectorDrawer({
  inspectedNode,
  prevNode,
  nextNode,
  statusLabel,
  progressPct,
  isRunning,
  hasError,
  resolvedErrorBanner,
  liveLogs,
}: {
  inspectedNode?: WorkflowNodeItem | null;
  prevNode?: WorkflowNodeItem | null;
  nextNode?: WorkflowNodeItem | null;
  statusLabel: string;
  progressPct: number;
  isRunning: boolean;
  hasError: boolean;
  resolvedErrorBanner?: string;
  liveLogs?: WorkflowLiveLogItem[];
}) {
  const [tab, setTab] = React.useState<"inspector" | "timeline">("inspector");
  const [events, setEvents] = React.useState<TimelineEntry[]>([]);
  const startedAtRef = React.useRef<number>(Date.now());
  const lastSignatureRef = React.useRef<string>("");

  React.useEffect(() => {
    const cleanText = (resolvedErrorBanner || statusLabel || "").trim();
    if (!cleanText) return;
    const sig = `${Math.round(progressPct)}|${cleanText}|${hasError ? "err" : isRunning ? "run" : "done"}`;
    if (sig === lastSignatureRef.current) return;
    lastSignatureRef.current = sig;

    const timer = window.setTimeout(() => {
      setEvents((prev) => {
        const shouldReset = prev.length === 0 || (isRunning && progressPct <= 12 && prev.length > 3);
        if (shouldReset) {
          startedAtRef.current = Date.now();
        }
        const elapsedSec = Math.max(0, (Date.now() - startedAtRef.current) / 1000);
        const tone: TimelineEntry["tone"] = hasError
          ? "error"
          : !isRunning && progressPct >= 100
            ? "done"
            : cleanText.toLowerCase().includes("fallback") || cleanText.toLowerCase().includes("warning")
              ? "warn"
              : "active";

        const nextItem: TimelineEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          elapsed: `+${elapsedSec.toFixed(1)}s`,
          text: cleanText,
          tone,
        };
        const base = shouldReset ? [] : prev;
        if (base.length > 0 && base[base.length - 1].text === cleanText) {
          return base;
        }
        return [...base, nextItem].slice(-12);
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [statusLabel, progressPct, isRunning, hasError, resolvedErrorBanner]);

  const feedItems: TimelineEntry[] =
    liveLogs && liveLogs.length > 0
      ? liveLogs.map((l, i) => ({
          id: `log-${i}-${l.timestamp || i}`,
          elapsed: l.timestamp
            ? new Date(l.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })
            : `#${i + 1}`,
          text: l.message,
          tone:
            l.level === "error"
              ? "error"
              : l.level === "warn"
                ? "warn"
                : "active",
        }))
      : events;

  const latestImportantLog =
    feedItems.length > 0
      ? [...feedItems].reverse().find((e) => e.tone === "error") ||
        feedItems[feedItems.length - 1]
      : null;

  return (
    <>
      {inspectedNode ? (
        <div
          className={`border-t px-4 py-2.5 text-xs ${
            inspectedNode.status === "error"
              ? "border-rose-500/35 bg-rose-500/8"
              : inspectedNode.status === "warning"
                ? "border-amber-500/35 bg-amber-500/8"
                : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/25"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setTab("inspector")}
                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                  tab === "inspector"
                    ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Node {inspectedNode.stepNumber}: {inspectedNode.title}
              </button>
              <button
                type="button"
                onClick={() => setTab("timeline")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                  tab === "timeline"
                    ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    hasError
                      ? "bg-rose-400"
                      : isRunning
                        ? "animate-pulse bg-emerald-400"
                        : "bg-slate-400"
                  }`}
                />
                Live Feed ({feedItems.length})
              </button>
              {tab === "inspector" && prevNode ? (
                <span className="text-[var(--text-muted)]">
                  · From <strong className="text-[var(--text-secondary)]">{prevNode.title}</strong>
                </span>
              ) : null}
              {tab === "inspector" && nextNode ? (
                <span className="text-[var(--text-muted)]">
                  → Next <strong className="text-[var(--text-secondary)]">{nextNode.title}</strong>
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {inspectedNode.metric ? (
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    inspectedNode.status === "error"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-indigo-500/15 text-indigo-300"
                  }`}
                >
                  {inspectedNode.metric}
                </span>
              ) : null}
              {inspectedNode.ioLabel ? (
                <span className="font-mono text-[10px] text-indigo-400">
                  {inspectedNode.ioLabel}
                </span>
              ) : null}
            </div>
          </div>

          {tab === "timeline" ? (
            <div className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1 font-mono text-[10.5px]">
              {feedItems.length === 0 ? (
                <p className="text-[var(--text-muted)]">Waiting for execution telemetry...</p>
              ) : (
                [...feedItems].reverse().map((ev) => (
                  <div
                    key={ev.id}
                    className={`flex items-start gap-2 rounded-md px-2 py-1 ${
                      ev.tone === "error"
                        ? "border border-rose-500/30 bg-rose-500/10"
                        : ev.tone === "warn"
                          ? "border border-amber-500/25 bg-amber-500/10"
                          : "bg-[var(--bg-surface)]/70"
                    }`}
                  >
                    <span className="shrink-0 text-[var(--text-muted)]">{ev.elapsed}</span>
                    <span
                      className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                        ev.tone === "error"
                          ? "bg-rose-400"
                          : ev.tone === "warn"
                            ? "bg-amber-400"
                            : ev.tone === "done"
                              ? "bg-emerald-400"
                              : "bg-indigo-400"
                      }`}
                    />
                    <span
                      className={`break-words ${
                        ev.tone === "error"
                          ? "font-medium text-rose-300"
                          : ev.tone === "warn"
                            ? "text-amber-300"
                            : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {ev.text}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              {inspectedNode.error ? (
                <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 p-2 text-[11px] font-medium text-rose-300">
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span className="break-words">{inspectedNode.error}</span>
                </div>
              ) : inspectedNode.warning ? (
                <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] font-medium text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{inspectedNode.warning}</span>
                </div>
              ) : inspectedNode.detail ? (
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  {inspectedNode.detail}
                </p>
              ) : null}

              {latestImportantLog &&
              latestImportantLog.text !== inspectedNode.error &&
              latestImportantLog.text !== inspectedNode.detail ? (
                <button
                  type="button"
                  onClick={() => setTab("timeline")}
                  className="mt-1.5 flex w-full items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 px-2.5 py-1 text-left font-mono text-[10px] hover:border-indigo-500/40"
                >
                  <span className="truncate text-[var(--text-secondary)]">
                    <span className="mr-1.5 text-[var(--text-muted)]">
                      [{latestImportantLog.elapsed}]
                    </span>
                    <span
                      className={
                        latestImportantLog.tone === "error"
                          ? "text-rose-300"
                          : latestImportantLog.tone === "warn"
                            ? "text-amber-300"
                            : ""
                      }
                    >
                      {latestImportantLog.text}
                    </span>
                  </span>
                  <span className="shrink-0 text-[9.5px] font-semibold text-indigo-400">
                    All logs →
                  </span>
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* Top-level error bar if pipeline failed without node-specific text */}
      {resolvedErrorBanner && inspectedNode?.error !== resolvedErrorBanner ? (
        <div className="flex items-start gap-2 border-t border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-[11px] font-medium text-rose-300">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span className="break-words">{resolvedErrorBanner}</span>
        </div>
      ) : null}
    </>
  );
}
