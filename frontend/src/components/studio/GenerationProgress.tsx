"use client";

import React from "react";
import { Database, Film, Image as ImageIcon, Mic, Sparkles } from "lucide-react";
import {
  WorkflowPipeline,
  type WorkflowNodeItem,
  type WorkflowNodeStatus,
} from "@frontend/components/shared/WorkflowPipeline";

export interface MasterPipelineProgressProps {
  activeStep: number; // 0..5 (5 = all complete)
  progressPct: number; // 0..100
  statusLabel: string;
  includeImage: boolean;
  includeVideo: boolean;
  isError?: boolean;
  errorStep?: number | null;
  errorMessage?: string;
  warningMessage?: string;
  warningStep?: number | null;
  onRetry?: () => void;
  onDismiss?: () => void;
}

const STUDIO_STAGE_DEFS = [
  {
    id: "memory",
    title: "Uniqueness Guard",
    subtitle: "Scan last 15 posts",
    ioLabel: "Vault → Context",
    edgeLabel: "Context",
    detail: "Reads MongoDB history so hook & angle stay fresh.",
    icon: Database,
  },
  {
    id: "script",
    title: "Gemini Copy + Plan",
    subtitle: "JSON copy & scenes",
    ioLabel: "Brief → JSON Script",
    edgeLabel: "JSON Plan",
    detail: "Crafts hook, post copy, SEO tags, audio lines & dynamic visual scenes.",
    icon: Sparkles,
  },
  {
    id: "images",
    title: "CF FLUX Visuals",
    subtitle: "Dynamic 9:16 scenes",
    ioLabel: "Prompts → 9:16 PNGs",
    edgeLabel: "Scene Visuals",
    detail: "Generates content-matched Cloudflare FLUX / Gemini visuals.",
    icon: ImageIcon,
  },
  {
    id: "audio",
    title: "Continuous Audio",
    subtitle: "Voice + Word Sync",
    ioLabel: "Script → MP3 Flow",
    edgeLabel: "Audio MP3",
    detail: "Synthesizes natural flow voiceover + word boundary timing.",
    icon: Mic,
  },
  {
    id: "video",
    title: "FFmpeg 9:16 MP4",
    subtitle: "Top Hook + Captions",
    ioLabel: "Media → H.264 MP4",
    edgeLabel: "9:16 MP4",
    detail: "Renders Ken Burns motion, multi-color captions & mastered audio.",
    icon: Film,
  },
] as const;

function resolveStudioNodeMetric(
  nodeId: string,
  status: WorkflowNodeStatus,
  statusLabel: string,
  progressPct: number
): string | undefined {
  if (status === "error") return "Failed";
  if (status === "warning") return "Fallback";
  if (status === "completed") {
    return nodeId === "images" ? "Visuals OK" : "Done";
  }
  if (status !== "running") return undefined;

  const sceneMatch = statusLabel.match(/(\d+\s*\/\s*\d+)/);
  if (sceneMatch && nodeId === "images") {
    return `Scene ${sceneMatch[1].replace(/\s+/g, "")}`;
  }
  const voiceMatch = statusLabel.match(/([a-z]{2}-[A-Z]{2}-\w+Neural)/i);
  if (voiceMatch) {
    return voiceMatch[1].replace(/^[a-z]{2}-[A-Z]{2}-/i, "");
  }
  const durMatch = statusLabel.match(/(\d+(?:\.\d+)?s)\b/i);
  if (durMatch && (nodeId === "audio" || nodeId === "video")) {
    return durMatch[1];
  }
  return `${Math.max(4, Math.min(99, Math.round(progressPct)))}%`;
}

export function GenerationProgress({
  activeStep,
  progressPct,
  statusLabel,
  includeImage,
  includeVideo,
  isError = false,
  errorStep,
  errorMessage,
  warningMessage,
  warningStep,
  onRetry,
  onDismiss,
}: MasterPipelineProgressProps) {
  const visibleDefs = !includeImage
    ? STUDIO_STAGE_DEFS.slice(0, 2)
    : !includeVideo
      ? STUDIO_STAGE_DEFS.slice(0, 3)
      : STUDIO_STAGE_DEFS;

  const totalCount = visibleDefs.length;
  const resolvedErrorStep =
    isError && typeof errorStep === "number"
      ? Math.min(totalCount - 1, Math.max(0, errorStep))
      : isError
        ? Math.min(totalCount - 1, Math.max(0, activeStep))
        : null;

  const resolvedWarningStep =
    !isError && warningMessage && typeof warningStep === "number"
      ? Math.min(totalCount - 1, Math.max(0, warningStep))
      : !isError && warningMessage
        ? Math.max(0, totalCount - 1)
        : null;

  const isRunning = !isError && activeStep < totalCount && progressPct < 100;

  const nodes: WorkflowNodeItem[] = visibleDefs.map((def, idx) => {
    let status: WorkflowNodeStatus = "pending";
    if (resolvedErrorStep !== null) {
      if (idx < resolvedErrorStep) status = "completed";
      else if (idx === resolvedErrorStep) status = "error";
      else status = "pending";
    } else if (activeStep >= totalCount || progressPct >= 100) {
      status = resolvedWarningStep === idx ? "warning" : "completed";
    } else if (idx < activeStep) {
      status = resolvedWarningStep === idx ? "warning" : "completed";
    } else if (idx === activeStep) {
      status = "running";
    }

    return {
      id: def.id,
      stepNumber: idx + 1,
      title: def.title,
      subtitle: def.subtitle,
      ioLabel: def.ioLabel,
      edgeLabel: def.edgeLabel,
      metric: resolveStudioNodeMetric(def.id, status, statusLabel, progressPct),
      status,
      detail: status === "running" ? statusLabel : def.detail,
      error: status === "error" ? errorMessage || statusLabel : undefined,
      warning: status === "warning" ? warningMessage : undefined,
      icon: def.icon,
    };
  });

  return (
    <WorkflowPipeline
      title="Studio Creation Workflow"
      badgeLabel={includeVideo ? "Dynamic Scenes + Audio + MP4" : "PostLok AI Flow"}
      progressPct={progressPct}
      statusLabel={statusLabel}
      nodes={nodes}
      isRunning={isRunning}
      hasError={isError}
      errorMessage={errorMessage}
      onRetry={onRetry}
      onDismiss={onDismiss}
    />
  );
}
