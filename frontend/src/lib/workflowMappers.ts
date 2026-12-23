import {
  Bot,
  Film,
  Image as ImageIcon,
  Mic,
  Radio,
  Send,
  Sparkles,
} from "lucide-react";
import type {
  WorkflowNodeItem,
  WorkflowNodeStatus,
} from "@frontend/components/shared/WorkflowPipeline";

const AUTOMATION_STAGE_ORDER = [
  "fetching",
  "analyzing",
  "rewriting",
  "imaging",
  "audio",
  "publishing",
] as const;

const AUTOMATION_NODE_META: Array<{
  id: (typeof AUTOMATION_STAGE_ORDER)[number];
  title: string;
  subtitle: string;
  ioLabel: string;
  minPct: number;
  icon: typeof Radio;
}> = [
  {
    id: "fetching",
    title: "Fetch Feeds",
    subtitle: "Scan tracked sources",
    ioLabel: "Sources → Raw Posts",
    minPct: 15,
    icon: Radio,
  },
  {
    id: "analyzing",
    title: "AI Triage",
    subtitle: "Score & drop spam",
    ioLabel: "Raw → Score 0-100",
    minPct: 35,
    icon: Bot,
  },
  {
    id: "rewriting",
    title: "AI Rewrite",
    subtitle: "Copy & SEO plan",
    ioLabel: "Idea → JSON Script",
    minPct: 58,
    icon: Sparkles,
  },
  {
    id: "imaging",
    title: "CF 9:16 Visuals",
    subtitle: "Dynamic 9:16 scenes",
    ioLabel: "Prompts → 9:16 Art",
    minPct: 72,
    icon: ImageIcon,
  },
  {
    id: "audio",
    title: "Audio + MP4",
    subtitle: "Voice & libass Reel",
    ioLabel: "Scenes → H.264 MP4",
    minPct: 84,
    icon: Mic,
  },
  {
    id: "publishing",
    title: "Auto-Publish",
    subtitle: "FB / IG / YT Shorts",
    ioLabel: "MP4 → Live Channels",
    minPct: 95,
    icon: Send,
  },
];

export function formatWorkflowErrorText(raw?: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const jsonStart = trimmed.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        const prefix = parsed.error.code
          ? `AI ${parsed.error.code}${parsed.error.status ? ` ${parsed.error.status}` : ""}`
          : "AI Error";
        const head = jsonStart > 0 ? `${trimmed.slice(0, jsonStart).trim()} ` : "";
        return `${head}${prefix}: ${parsed.error.message}`;
      }
    } catch {
      // ignore invalid JSON suffix
    }
  }
  return trimmed;
}

function inferFailedStageIndex(
  lastStage?: string,
  liveMessage?: string,
  errorText?: string,
  liveProgress = 0
): number {
  const combined = `${liveMessage || ""} ${errorText || ""}`.toLowerCase();
  if (/publish|facebook|instagram|youtube|graph api|auto-publish/.test(combined)) return 5;
  if (/ffmpeg|mp4|audio|tts|voiceover/.test(combined)) return 4;
  if (/cloudflare|flux|image|scene/.test(combined)) return 3;
  if (/rewrit|humanpost|stage 3/.test(combined)) return 2;
  if (/analy|triage|score|gemini|503|unavailable|quota|overload/.test(combined)) return 1;
  if (/fetch|rss|feed|scrape/.test(combined)) return 0;

  const exactIdx = AUTOMATION_STAGE_ORDER.indexOf(
    (lastStage || "") as (typeof AUTOMATION_STAGE_ORDER)[number]
  );
  if (exactIdx >= 0) return exactIdx;

  let best = 0;
  AUTOMATION_NODE_META.forEach((m, idx) => {
    if (liveProgress >= m.minPct) best = idx;
  });
  return best;
}

const AUTOMATION_EDGE_LABELS: Record<string, string> = {
  fetching: "Feeds",
  analyzing: "Scored",
  rewriting: "JSON Plan",
  imaging: "Scene Art",
  audio: "MP4 Render",
  publishing: "Live",
};

function resolveAutomationMetric(
  nodeId: string,
  status: WorkflowNodeStatus,
  liveMessage: string,
  prog: number
): string | undefined {
  if (status === "error") return "Failed";
  if (status === "warning") return "Warning";
  if (status === "completed") return "Done";
  if (status !== "running") return undefined;

  const sceneMatch = liveMessage.match(/(\d+\s*\/\s*\d+)/);
  if (sceneMatch && nodeId === "imaging") {
    return `Scene ${sceneMatch[1].replace(/\s+/g, "")}`;
  }
  const voiceMatch = liveMessage.match(/([a-z]{2}-[A-Z]{2}-\w+Neural)/i);
  if (voiceMatch) {
    return voiceMatch[1].replace(/^[a-z]{2}-[A-Z]{2}-/i, "");
  }
  return `${Math.max(4, Math.min(99, Math.round(prog)))}%`;
}

export function buildAutomationWorkflowNodes(params: {
  liveStage: string;
  liveProgress: number;
  liveMessage?: string;
  isRunning: boolean;
  lastActiveStage?: string;
  errorMessage?: string;
  warningMessage?: string;
  latestRunStatus?: string;
  autoGenerateReels?: boolean;
}): {
  nodes: WorkflowNodeItem[];
  hasError: boolean;
  hasPartialError: boolean;
  progressPct: number;
  resolvedError: string;
} {
  const isFailed =
    params.liveStage === "failed" ||
    (!params.isRunning && params.latestRunStatus === "failed");
  const isPartialError =
    !isFailed &&
    (params.liveStage === "partial_error" ||
      (!params.isRunning &&
        (params.latestRunStatus === "partial_error" || Boolean(params.errorMessage))));
  const isCompleted = params.liveStage === "completed" && !isFailed && !isPartialError;
  const prog = params.liveProgress || (params.isRunning ? 15 : 0);

  const visibleMeta =
    params.autoGenerateReels === false
      ? AUTOMATION_NODE_META.filter((m) => m.id !== "audio")
      : AUTOMATION_NODE_META;

  const failIdx =
    isFailed || isPartialError
      ? Math.min(
          visibleMeta.length - 1,
          inferFailedStageIndex(
            params.lastActiveStage,
            params.liveMessage,
            params.errorMessage,
            prog
          )
        )
      : -1;

  const currentIdx = visibleMeta.findIndex((m) => m.id === params.liveStage);

  const resolvedError =
    isFailed || isPartialError
      ? formatWorkflowErrorText(
          params.errorMessage ||
            params.liveMessage?.replace(/^(Error|Completed with errors):\s*/i, "")
        ) || "Automation pipeline encountered an error."
      : "";

  const nodes: WorkflowNodeItem[] = visibleMeta.map((meta, idx) => {
    let status: WorkflowNodeStatus = "pending";
    if (isFailed) {
      if (idx < failIdx) status = "completed";
      else if (idx === failIdx) status = "error";
      else status = "pending";
    } else if (isPartialError) {
      if (idx === failIdx) status = "error";
      else status = "completed";
    } else if (isCompleted) {
      status = params.warningMessage && idx === visibleMeta.length - 1 ? "warning" : "completed";
    } else if (currentIdx >= 0) {
      if (idx < currentIdx) status = "completed";
      else if (idx === currentIdx) status = "running";
    } else if (prog >= meta.minPct) {
      status = "completed";
    } else if (params.isRunning && idx === 0) {
      status = "running";
    }

    return {
      id: meta.id,
      stepNumber: idx + 1,
      title: meta.title,
      subtitle: meta.subtitle,
      ioLabel: meta.ioLabel,
      edgeLabel: AUTOMATION_EDGE_LABELS[meta.id],
      metric: resolveAutomationMetric(
        meta.id,
        status,
        params.liveMessage || "",
        prog
      ),
      status,
      detail:
        status === "running"
          ? params.liveMessage || `${meta.title} in progress...`
          : meta.subtitle,
      error: status === "error" ? resolvedError : undefined,
      warning: status === "warning" ? params.warningMessage : undefined,
      icon: meta.id === "audio" ? Film : meta.icon,
    };
  });

  const progressPct = isCompleted || isPartialError
    ? 100
    : isFailed
      ? Math.max(12, Math.min(95, prog || (failIdx + 1) * 16))
      : prog;

  return {
    nodes,
    hasError: isFailed || isPartialError,
    hasPartialError: isPartialError,
    progressPct,
    resolvedError,
  };
}
