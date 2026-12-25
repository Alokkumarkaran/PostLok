"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  EyeOff,
  Filter,
  FlaskConical,
  Heart,
  Loader2,
  MessageCircleReply,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  ThumbsUp,
  Trash2,
  Zap,
} from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import { apiFetch } from "@frontend/lib/apiClient";
import type { PublishTargetPlatform } from "@shared/constants";

type CommentMode = "off" | "manual_approve" | "auto";
type TabId = "inbox" | "workflow" | "rules" | "simulator";
type LanguageMode = "match_comment" | "Hindi" | "Hinglish" | "English";

interface KeywordRule {
  id: string;
  name: string;
  keywords: string[];
  matchMode: "contains" | "exact";
  platforms: PublishTargetPlatform[];
  action: "reply" | "hide" | "skip" | "escalate";
  replyTemplate: string;
  enabled: boolean;
  hitsCount: number;
}

interface QuickTemplate {
  id: string;
  title: string;
  category: string;
  text: string;
}

interface CommentConfig {
  mode: CommentMode;
  pollIntervalMinutes: number;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastSyncSummary: string;
  enabledPlatforms: {
    facebook: boolean;
    instagram: boolean;
    youtube: boolean;
  };
  replyLanguageMode: LanguageMode;
  replyTone: string;
  customSystemPrompt: string;
  maxReplyLengthChars: number;
  includeEmojis: boolean;
  signature: string;
  minConfidenceForAuto: number;
  autoReplyPositive: boolean;
  autoReplyQuestions: boolean;
  autoReplyLeads: boolean;
  autoReplyComplaints: boolean;
  autoLikePositive: boolean;
  autoHideSpam: boolean;
  autoIgnoreTrolls: boolean;
  autoHideTrolls: boolean;
  maxAutoRepliesPerRun: number;
  maxRepliesPerHour: number;
  delaySecondsMin: number;
  delaySecondsMax: number;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  keywordRules: KeywordRule[];
  quickTemplates: QuickTemplate[];
}

interface CommentStats {
  total: number;
  pending: number;
  escalated: number;
  replied: number;
  autoReplied: number;
  hidden: number;
  skipped: number;
  failed: number;
  avgConfidence: number;
}

interface CommentDTO {
  _id: string;
  platform: PublishTargetPlatform;
  postCaptionPreview: string;
  postUrl: string;
  externalCommentId: string;
  authorName: string;
  text: string;
  likeCount: number;
  commentedAt: string;
  sentiment: string;
  intent: string;
  priority: "high" | "medium" | "low";
  languageDetected: string;
  aiSuggestedReply: string;
  aiAlternateReplies: string[];
  aiSuggestedAction: string;
  aiConfidence: number;
  aiReason: string;
  matchedRuleName?: string;
  status:
    | "pending"
    | "replied"
    | "auto_replied"
    | "escalated"
    | "hidden"
    | "skipped"
    | "failed";
  replyModeUsed?: "auto" | "manual" | "rule" | null;
  finalReplyText: string;
  repliedAt?: string | null;
  likedByPage: boolean;
  isHidden: boolean;
  isStarred: boolean;
  internalNote: string;
  errorMessage: string;
}

interface SimAnalysis {
  sentiment: string;
  intent: string;
  priority: string;
  languageDetected: string;
  suggestedReply: string;
  alternateReplies: string[];
  suggestedAction: string;
  confidence: number;
  reason: string;
  matchedRuleName?: string;
}

const TONE_OPTIONS = [
  "Warm & Friendly",
  "Sharp & Witty",
  "Professional Support",
  "Community Builder",
  "Sales & Lead Closer",
] as const;

const SENTIMENT_STYLES: Record<string, string> = {
  positive: "bg-emerald-500/15 text-emerald-400",
  praise: "bg-teal-500/15 text-teal-300",
  question: "bg-sky-500/15 text-sky-400",
  lead: "bg-amber-500/15 text-amber-300",
  complaint: "bg-rose-500/15 text-rose-400",
  troll: "bg-orange-500/15 text-orange-400",
  spam: "bg-red-500/15 text-red-400",
  neutral: "bg-zinc-500/15 text-[var(--text-secondary)]",
};

const PLATFORM_STYLES: Record<PublishTargetPlatform, string> = {
  facebook: "bg-sky-500/15 text-sky-400 border-sky-500/25",
  instagram: "bg-pink-500/15 text-pink-400 border-pink-500/25",
  youtube: "bg-rose-500/15 text-rose-400 border-rose-500/25",
};

const STATUS_LABELS: Record<CommentDTO["status"], { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "bg-amber-500/15 text-amber-300" },
  escalated: { label: "Needs Human", cls: "bg-rose-500/15 text-rose-300" },
  replied: { label: "Replied", cls: "bg-teal-500/15 text-teal-300" },
  auto_replied: { label: "Auto-Replied", cls: "bg-emerald-500/15 text-emerald-300" },
  hidden: { label: "Hidden", cls: "bg-zinc-500/20 text-[var(--text-muted)]" },
  skipped: { label: "Skipped", cls: "bg-zinc-500/15 text-[var(--text-muted)]" },
  failed: { label: "Failed", cls: "bg-red-500/20 text-red-300" },
};

const STARTER_RULES: Omit<KeywordRule, "id" | "hitsCount">[] = [
  {
    name: "Price / DM Inquiry",
    keywords: ["price", "cost", "rate", "kitne ka", "dm details", "how to buy"],
    matchMode: "contains",
    platforms: ["facebook", "instagram", "youtube"],
    action: "reply",
    replyTemplate:
      "Thanks for asking, {author}! Please send us a quick DM and we'll share complete details right away. 💬",
    enabled: true,
  },
  {
    name: "Spam & Scam Blocker",
    keywords: ["crypto profit", "whatsapp me", "telegram link", "free bitcoin", "earn 50000"],
    matchMode: "contains",
    platforms: ["facebook", "instagram"],
    action: "hide",
    replyTemplate: "",
    enabled: true,
  },
  {
    name: "Collab / Sponsorship",
    keywords: ["collab", "collaboration", "sponsorship", "promote", "business inquiry"],
    matchMode: "contains",
    platforms: ["facebook", "instagram", "youtube"],
    action: "escalate",
    replyTemplate: "",
    enabled: true,
  },
  {
    name: "Hindi Greeting Auto-Reply",
    keywords: ["namaste", "ram ram", "jai hind", "pranam", "नमस्ते", "जय हिन्द"],
    matchMode: "contains",
    platforms: ["facebook", "instagram", "youtube"],
    action: "reply",
    replyTemplate: "नमस्ते {author}! जुड़ने और सपोर्ट करने के लिए दिल से धन्यवाद! 🙏",
    enabled: true,
  },
];

function formatRelTime(iso?: string | null): string {
  if (!iso) return "";
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function CommentsPage() {
  const { toast } = useToast();
  const { activeCollection } = useCollections();

  const [tab, setTab] = useState<TabId>("inbox");
  const [config, setConfig] = useState<CommentConfig | null>(null);
  const [stats, setStats] = useState<CommentStats>({
    total: 0,
    pending: 0,
    escalated: 0,
    replied: 0,
    autoReplied: 0,
    hidden: 0,
    skipped: 0,
    failed: 0,
    avgConfidence: 0,
  });
  const [comments, setComments] = useState<CommentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState("all");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [sentimentFilter, setSentimentFilter] = useState("all");
  const [starredOnly, setStarredOnly] = useState(false);
  const [search, setSearch] = useState("");

  // Selection & Composer
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [replyDraft, setReplyDraft] = useState("");
  const [customRegenInstruction, setCustomRegenInstruction] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [acting, setActing] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Rule creator form
  const [newRuleName, setNewRuleName] = useState("");
  const [newRuleKeywords, setNewRuleKeywords] = useState("");
  const [newRuleAction, setNewRuleAction] = useState<KeywordRule["action"]>("reply");
  const [newRuleTemplate, setNewRuleTemplate] = useState("");
  const [newRuleMatchMode, setNewRuleMatchMode] =
    useState<KeywordRule["matchMode"]>("contains");

  // Quick template creator
  const [newTplTitle, setNewTplTitle] = useState("");
  const [newTplCategory, setNewTplCategory] = useState("General");
  const [newTplText, setNewTplText] = useState("");

  // Simulator state
  const [simPlatform, setSimPlatform] = useState<PublishTargetPlatform>("facebook");
  const [simAuthor, setSimAuthor] = useState("Priya Sharma");
  const [simCaption, setSimCaption] = useState(
    "Aaj hum baat kar rahe hain naye smart creator tools aur local growth ke baare mein!"
  );
  const [simComment, setSimComment] = useState("");
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<SimAnalysis | null>(null);

  const loadConfig = useCallback(async () => {
    const res = await apiFetch("/api/comments/config", { cache: "no-store" });
    const data = await res.json();
    if (data?.config) setConfig(data.config as CommentConfig);
    if (data?.stats) setStats(data.stats as CommentStats);
  }, []);

  const loadComments = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (platformFilter !== "all") params.set("platform", platformFilter);
    if (sentimentFilter !== "all") params.set("sentiment", sentimentFilter);
    if (starredOnly) params.set("starred", "true");
    if (search.trim()) params.set("q", search.trim());

    const res = await apiFetch(`/api/comments?${params.toString()}`, {
      cache: "no-store",
    });
    const data = await res.json();
    if (Array.isArray(data?.comments)) {
      const list = data.comments as CommentDTO[];
      setComments(list);
      setActiveId((prev) =>
        prev && list.some((c) => c._id === prev) ? prev : list[0]?._id || null
      );
    }
  }, [statusFilter, platformFilter, sentimentFilter, starredOnly, search]);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadConfig(), loadComments()])
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [loadConfig, loadComments]);

  const activeComment = useMemo(
    () => comments.find((c) => c._id === activeId) || null,
    [comments, activeId]
  );

  useEffect(() => {
    if (!activeComment) {
      setReplyDraft("");
      setNoteDraft("");
      return;
    }
    setReplyDraft(activeComment.finalReplyText || activeComment.aiSuggestedReply || "");
    setNoteDraft(activeComment.internalNote || "");
  }, [activeComment]);

  const saveConfigPatch = async (
    patch: Partial<CommentConfig>,
    toastTitle?: string
  ) => {
    setSavingConfig(true);
    try {
      const res = await apiFetch("/api/comments/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings");
      if (data.config) setConfig(data.config);
      if (data.stats) setStats(data.stats);
      if (toastTitle) toast({ title: toastTitle, kind: "success" });
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch("/api/comments/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sync failed");
      if (data.stats) setStats(data.stats);
      await Promise.all([loadConfig(), loadComments()]);
      toast({
        title: "Comments synced!",
        description: data.summary || "Inbox updated.",
        kind: data.errors?.length ? "info" : "success",
      });
    } catch (err) {
      toast({
        title: "Sync failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleSendReply = async (alsoLike = false) => {
    if (!activeComment || !replyDraft.trim()) return;
    setSendingReply(true);
    try {
      const res = await apiFetch(`/api/comments/${activeComment._id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replyText: replyDraft.trim(), alsoLike }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Reply failed");
      if (data.comment) {
        setComments((prev) =>
          prev.map((c) => (c._id === activeComment._id ? data.comment : c))
        );
      }
      if (data.stats) setStats(data.stats);
      toast({
        title: `Replied on ${activeComment.platform.toUpperCase()}!`,
        description: alsoLike ? "Liked and replied successfully." : "Live reply posted.",
        kind: "success",
      });
    } catch (err) {
      toast({
        title: "Reply failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleRegenerate = async (instruction?: string, toneOverride?: string) => {
    if (!activeComment) return;
    setRegenerating(true);
    try {
      const res = await apiFetch(`/api/comments/${activeComment._id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: instruction ?? customRegenInstruction.trim(),
          tone: toneOverride,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Regeneration failed");
      if (data.comment) {
        setComments((prev) =>
          prev.map((c) => (c._id === activeComment._id ? data.comment : c))
        );
        setReplyDraft(data.comment.aiSuggestedReply || "");
      }
      toast({ title: "Fresh AI reply generated!", kind: "success" });
    } catch (err) {
      toast({
        title: "Regenerate failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setRegenerating(false);
    }
  };

  const handleCommentAction = async (
    action:
      | "like"
      | "hide"
      | "unhide"
      | "skip"
      | "escalate"
      | "star"
      | "unstar"
      | "note"
      | "delete_remote"
  ) => {
    if (!activeComment) return;
    if (
      action === "delete_remote" &&
      !window.confirm("Permanently delete this comment from the social platform?")
    ) {
      return;
    }
    setActing(true);
    try {
      const res = await apiFetch(`/api/comments/${activeComment._id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note: noteDraft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed");
      if (action === "delete_remote") {
        setComments((prev) => prev.filter((c) => c._id !== activeComment._id));
        setActiveId(null);
        toast({ title: "Comment deleted", kind: "info" });
      } else if (data.comment) {
        setComments((prev) =>
          prev.map((c) => (c._id === activeComment._id ? data.comment : c))
        );
        if (data.stats) setStats(data.stats);
        toast({ title: `Action applied: ${action}`, kind: "success" });
      }
    } catch (err) {
      toast({
        title: "Action failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setActing(false);
    }
  };

  const handleBulkAction = async (action: "approve_reply" | "skip" | "hide") => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await apiFetch("/api/comments/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Bulk action failed");
      setSelectedIds([]);
      await loadComments();
      if (data.stats) setStats(data.stats);
      toast({
        title: `Bulk ${action.replace("_", " ")} finished`,
        description: `${data.okCount} succeeded${data.failCount ? ` · ${data.failCount} failed` : ""}`,
        kind: data.failCount ? "info" : "success",
      });
    } catch (err) {
      toast({
        title: "Bulk action failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simComment.trim()) return;
    setSimRunning(true);
    setSimResult(null);
    try {
      const res = await apiFetch("/api/comments/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: simPlatform,
          authorName: simAuthor,
          commentText: simComment,
          postCaption: simCaption,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Simulation failed");
      setSimResult(data.analysis as SimAnalysis);
    } catch (err) {
      toast({
        title: "Simulation failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setSimRunning(false);
    }
  };

  const addKeywordRule = async (ruleObj: Omit<KeywordRule, "id" | "hitsCount">) => {
    if (!config) return;
    const nextRule: KeywordRule = {
      ...ruleObj,
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      hitsCount: 0,
    };
    await saveConfigPatch(
      { keywordRules: [...(config.keywordRules || []), nextRule] },
      `Rule "${ruleObj.name}" added`
    );
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const keywords = newRuleKeywords
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!newRuleName.trim() || keywords.length === 0) return;
    await addKeywordRule({
      name: newRuleName.trim(),
      keywords,
      matchMode: newRuleMatchMode,
      platforms: ["facebook", "instagram", "youtube"],
      action: newRuleAction,
      replyTemplate: newRuleTemplate.trim(),
      enabled: true,
    });
    setNewRuleName("");
    setNewRuleKeywords("");
    setNewRuleTemplate("");
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || !newTplTitle.trim() || !newTplText.trim()) return;
    const next: QuickTemplate = {
      id: `tpl-${Date.now()}`,
      title: newTplTitle.trim(),
      category: newTplCategory.trim() || "General",
      text: newTplText.trim(),
    };
    await saveConfigPatch(
      { quickTemplates: [...(config.quickTemplates || []), next] },
      "Quick template saved"
    );
    setNewTplTitle("");
    setNewTplText("");
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-5">
      {/* Premium Hero Control Bar */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_65%_100%_at_90%_0%,rgba(20,184,166,0.18),transparent_70%)]"
        />
        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h1 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
              <MessageCircleReply className="h-5 w-5 text-teal-400" />
              Smart Comment Reply Studio
              <ActiveCollectionBadge />
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)] sm:text-sm">
              Dynamic AI replies, keyword rules, spam auto-hide, lead escalation &amp; 1-click approval across Facebook, Instagram &amp; YouTube Shorts.
            </p>
            {config?.lastSyncSummary ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Clock className="h-3 w-3 text-teal-400" />
                {config.lastSyncSummary}
                {config.lastSyncedAt ? ` · ${formatRelTime(config.lastSyncedAt)}` : ""}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* 3-State Mode Switcher: OFF / MANUAL APPROVE / AUTO-PILOT */}
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 p-1">
              {(
                [
                  { id: "off", label: "Off", activeCls: "bg-zinc-600 text-white" },
                  {
                    id: "manual_approve",
                    label: "Manual Review",
                    activeCls: "bg-amber-500/90 text-zinc-950",
                  },
                  {
                    id: "auto",
                    label: "Auto-Pilot ON",
                    activeCls: "bg-teal-500 text-zinc-950",
                  },
                ] as const
              ).map((m) => {
                const active = config?.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={savingConfig || !config}
                    onClick={() =>
                      void saveConfigPatch(
                        { mode: m.id },
                        m.id === "auto"
                          ? "Comment Auto-Pilot ENABLED"
                          : m.id === "manual_approve"
                            ? "Switched to Manual Review mode"
                            : "Comment automation turned OFF"
                      )
                    }
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? `${m.activeCls} shadow-sm`
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {m.id === "auto" && active ? (
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-950" />
                    ) : null}
                    {m.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void handleSyncNow()}
              disabled={syncing}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white shadow-md shadow-teal-600/20 transition hover:bg-teal-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Sync Comments"}
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="relative mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Total Synced", val: stats.total, cls: "text-[var(--text-primary)]" },
            { label: "Pending Review", val: stats.pending, cls: "text-amber-400" },
            { label: "Escalated", val: stats.escalated, cls: "text-rose-400" },
            { label: "Auto-Replied", val: stats.autoReplied, cls: "text-emerald-400" },
            { label: "Manual Replied", val: stats.replied, cls: "text-teal-400" },
            {
              label: "Spam Hidden",
              val: stats.hidden,
              cls: "text-[var(--text-secondary)]",
              sub: stats.avgConfidence ? `${stats.avgConfidence}% avg AI conf.` : undefined,
            },
          ].map((k) => (
            <div
              key={k.label}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3 py-2.5"
            >
              <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {k.label}
              </p>
              <p className={`mt-0.5 font-display text-xl font-bold ${k.cls}`}>
                {k.val}
              </p>
              {k.sub ? (
                <p className="text-[10px] text-[var(--text-muted)]">{k.sub}</p>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
        {(
          [
            { id: "inbox", label: "Smart Inbox", icon: MessageCircleReply },
            { id: "workflow", label: "Auto-Reply Workflow", icon: SlidersHorizontal },
            { id: "rules", label: "Keyword Rules & Templates", icon: Zap },
            { id: "simulator", label: "Test Simulator", icon: FlaskConical },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-teal-500/15 text-teal-300 ring-1 ring-teal-500/35"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
              {item.id === "inbox" && stats.pending + stats.escalated > 0 ? (
                <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                  {stats.pending + stats.escalated}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* ───────────────────── TAB 1: SMART INBOX ───────────────────── */}
      {tab === "inbox" ? (
        <div className="space-y-3">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search comments, authors, or replies..."
                className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 pl-9 pr-3 text-xs outline-none focus:border-teal-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 text-xs outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="needs_review">Needs Review</option>
              <option value="pending">Pending</option>
              <option value="escalated">Escalated</option>
              <option value="auto_replied">Auto-Replied</option>
              <option value="replied">Manual Replied</option>
              <option value="hidden">Hidden / Spam</option>
              <option value="skipped">Skipped</option>
              <option value="failed">Failed</option>
            </select>

            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 text-xs outline-none"
            >
              <option value="all">All Platforms</option>
              <option value="facebook">Facebook</option>
              <option value="instagram">Instagram</option>
              <option value="youtube">YouTube</option>
            </select>

            <select
              value={sentimentFilter}
              onChange={(e) => setSentimentFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 text-xs outline-none"
            >
              <option value="all">All Sentiments</option>
              <option value="lead">Lead / Sales</option>
              <option value="question">Question</option>
              <option value="positive">Positive</option>
              <option value="praise">Praise</option>
              <option value="complaint">Complaint</option>
              <option value="spam">Spam</option>
              <option value="troll">Troll</option>
            </select>

            <button
              type="button"
              onClick={() => setStarredOnly((v) => !v)}
              className={`flex min-h-[38px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold transition ${
                starredOnly
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 text-[var(--text-secondary)]"
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${starredOnly ? "fill-amber-400" : ""}`} />
              VIP
            </button>
          </div>

          {/* Bulk Action Bar */}
          {selectedIds.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-500/35 bg-teal-500/10 px-4 py-2.5 text-xs">
              <span className="font-semibold text-teal-300">
                {selectedIds.length} comment(s) selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkAction("approve_reply")}
                  className="rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                >
                  Approve &amp; Send AI Replies
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkAction("skip")}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                >
                  Skip Selected
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkAction("hide")}
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  Hide Selected
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-[var(--text-muted)] hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>
          ) : null}

          {/* Split-Pane Inbox */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* Comment List */}
            <div className="space-y-2 xl:col-span-5">
              {loading ? (
                <div className="space-y-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-24 animate-pulse rounded-2xl bg-[var(--bg-surface)]"
                    />
                  ))}
                </div>
              ) : comments.length === 0 ? (
                <div className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-6 text-center">
                  <Filter className="h-8 w-8 text-[var(--text-muted)]" />
                  <p className="mt-3 text-sm font-semibold">No comments found</p>
                  <p className="mt-1 max-w-xs text-xs text-[var(--text-muted)]">
                    Click <strong>Sync Comments</strong> to pull live comments from {activeCollection?.name || "this collection"}, or try the <strong>Test Simulator</strong> tab right now!
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("simulator")}
                    className="mt-3 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500"
                  >
                    Open Test Simulator
                  </button>
                </div>
              ) : (
                <div className="max-h-[720px] space-y-2 overflow-y-auto pr-1">
                  {comments.map((c) => {
                    const isActive = c._id === activeId;
                    const checked = selectedIds.includes(c._id);
                    const st = STATUS_LABELS[c.status] || STATUS_LABELS.pending;

                    return (
                      <div
                        key={c._id}
                        onClick={() => setActiveId(c._id)}
                        className={`cursor-pointer rounded-2xl border p-3.5 transition ${
                          isActive
                            ? "border-teal-500/60 bg-teal-500/8 ring-1 ring-teal-500/30"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-teal-500/35"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleSelect(c._id)}
                            className="mt-1 h-4 w-4 accent-teal-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-[var(--text-primary)]">
                                  {c.authorName}
                                </span>
                                {c.isStarred ? (
                                  <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                                ) : null}
                                <span
                                  className={`rounded border px-1.5 py-0.2 text-[9px] font-bold uppercase ${PLATFORM_STYLES[c.platform]}`}
                                >
                                  {c.platform.slice(0, 2)}
                                </span>
                              </div>
                              <span className="text-[10px] text-[var(--text-muted)]">
                                {formatRelTime(c.commentedAt)}
                              </span>
                            </div>

                            <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                              {c.text}
                            </p>

                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className={`rounded-full px-2 py-0.5 font-semibold ${st.cls}`}>
                                {st.label}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 font-semibold capitalize ${
                                  SENTIMENT_STYLES[c.sentiment] || SENTIMENT_STYLES.neutral
                                }`}
                              >
                                {c.sentiment}
                              </span>
                              {c.priority === "high" ? (
                                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-bold text-rose-400">
                                  High Priority
                                </span>
                              ) : null}
                              {c.matchedRuleName ? (
                                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
                                  Rule: {c.matchedRuleName}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Detail & Reply Composer */}
            <div className="xl:col-span-7">
              {!activeComment ? (
                <div className="flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 p-8 text-center">
                  <MessageCircleReply className="h-9 w-9 text-teal-400/70" />
                  <p className="mt-3 text-sm font-semibold">
                    Select a comment to review &amp; reply
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-[var(--text-muted)]">
                    Every comment comes with Gemini&apos;s sentiment, intent, confidence score, dynamic reply draft, alternate tones &amp; instant moderation controls.
                  </p>
                </div>
              ) : (
                <motion.div
                  key={activeComment._id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm"
                >
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3.5">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-base font-bold">
                          {activeComment.authorName}
                        </h2>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${PLATFORM_STYLES[activeComment.platform]}`}
                        >
                          {activeComment.platform}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            STATUS_LABELS[activeComment.status].cls
                          }`}
                        >
                          {STATUS_LABELS[activeComment.status].label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {formatRelTime(activeComment.commentedAt)} · Language:{" "}
                        <strong>{activeComment.languageDetected}</strong> · Intent:{" "}
                        <strong className="capitalize">
                          {activeComment.intent.replace("_", " ")}
                        </strong>{" "}
                        · AI Confidence: <strong>{activeComment.aiConfidence}%</strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() =>
                          void handleCommentAction(
                            activeComment.isStarred ? "unstar" : "star"
                          )
                        }
                        title="Toggle VIP Star"
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            activeComment.isStarred
                              ? "fill-amber-400 text-amber-400"
                              : "text-[var(--text-muted)]"
                          }`}
                        />
                      </button>
                      {activeComment.postUrl ? (
                        <a
                          href={activeComment.postUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex h-9 items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-teal-500/40"
                        >
                          Post <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>
                  </div>

                  {/* Original Post Context */}
                  {activeComment.postCaptionPreview ? (
                    <div className="rounded-xl bg-[var(--bg-subtle)]/45 px-3 py-2 text-[11px] text-[var(--text-muted)]">
                      <span className="font-semibold text-[var(--text-secondary)]">
                        On Post:{" "}
                      </span>
                      {activeComment.postCaptionPreview}
                    </div>
                  ) : null}

                  {/* Actual Comment */}
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-4">
                    <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                      &ldquo;{activeComment.text}&rdquo;
                    </p>
                    {activeComment.aiReason ? (
                      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-teal-400">
                        <Sparkles className="h-3 w-3 shrink-0" />
                        {activeComment.aiReason}
                      </p>
                    ) : null}
                    {activeComment.errorMessage ? (
                      <p className="mt-2 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-300">
                        Error: {activeComment.errorMessage}
                      </p>
                    ) : null}
                  </div>

                  {/* Reply Composer */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-[var(--text-secondary)]">
                        Dynamic Reply Composer
                      </label>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {replyDraft.length} / {config?.maxReplyLengthChars || 280} chars
                      </span>
                    </div>

                    <textarea
                      rows={4}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder="Write or refine your reply..."
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-sm outline-none focus:border-teal-500"
                    />

                    {/* 1-Click Regenerate Chips */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { label: "Warmer", instruction: "Make it warmer and friendlier" },
                        { label: "Shorter", instruction: "Make it super crisp, 1 short sentence" },
                        {
                          label: "Ask Follow-Up",
                          instruction: "Add a natural engaging follow-up question to spark thread replies",
                        },
                        { label: "Hindi", instruction: "Rewrite strictly in natural Devanagari Hindi" },
                        { label: "Hinglish", instruction: "Rewrite strictly in casual Hinglish" },
                        { label: "Professional", tone: "Professional Support" },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          disabled={regenerating}
                          onClick={() =>
                            void handleRegenerate(
                              "instruction" in chip ? chip.instruction : undefined,
                              "tone" in chip ? chip.tone : undefined
                            )
                          }
                          className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition hover:border-teal-500/45 hover:text-teal-300 disabled:opacity-50"
                        >
                          ↻ {chip.label}
                        </button>
                      ))}
                    </div>

                    {/* Custom AI instruction */}
                    <div className="flex gap-2">
                      <input
                        value={customRegenInstruction}
                        onChange={(e) => setCustomRegenInstruction(e.target.value)}
                        placeholder="Custom AI tweak e.g. 'invite them to DM for link'..."
                        className="min-h-[38px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-3 text-xs outline-none focus:border-teal-500"
                      />
                      <button
                        type="button"
                        disabled={regenerating}
                        onClick={() => void handleRegenerate()}
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-500/12 px-3.5 text-xs font-semibold text-teal-300 hover:bg-teal-500/20 disabled:opacity-50"
                      >
                        {regenerating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        Regenerate
                      </button>
                    </div>

                    {/* Alternate Replies */}
                    {activeComment.aiAlternateReplies?.length ? (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Alternate AI Suggestions (click to use):
                        </p>
                        {activeComment.aiAlternateReplies.map((alt, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setReplyDraft(alt)}
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-3 py-2 text-left text-xs text-[var(--text-secondary)] transition hover:border-teal-500/40 hover:text-[var(--text-primary)]"
                          >
                            {alt}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {/* Quick Templates */}
                    {config?.quickTemplates?.length ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                          Templates:
                        </span>
                        {config.quickTemplates.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => setReplyDraft(tpl.text)}
                            className="rounded-lg bg-[var(--bg-subtle)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:text-teal-300"
                          >
                            + {tpl.title}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {/* Primary Action Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeComment.platform === "facebook" ? (
                        <button
                          type="button"
                          disabled={acting || activeComment.likedByPage}
                          onClick={() => void handleCommentAction("like")}
                          className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-xs font-semibold hover:border-teal-500/40 disabled:opacity-50"
                        >
                          <ThumbsUp
                            className={`h-3.5 w-3.5 ${
                              activeComment.likedByPage ? "text-teal-400" : ""
                            }`}
                          />
                          {activeComment.likedByPage ? "Liked" : "Like"}
                        </button>
                      ) : null}

                      {activeComment.platform !== "youtube" ? (
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() =>
                            void handleCommentAction(
                              activeComment.isHidden ? "unhide" : "hide"
                            )
                          }
                          className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-xs font-semibold hover:border-amber-500/40 disabled:opacity-50"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                          {activeComment.isHidden ? "Unhide" : "Hide"}
                        </button>
                      ) : null}

                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => void handleCommentAction("escalate")}
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-xs font-semibold text-rose-300 hover:border-rose-500/40 disabled:opacity-50"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Escalate
                      </button>

                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => void handleCommentAction("skip")}
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Skip
                      </button>

                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => void handleCommentAction("delete_remote")}
                        title="Delete from platform"
                        className="flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[var(--border-subtle)] text-rose-400 hover:bg-rose-500/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeComment.platform === "facebook" && !activeComment.likedByPage ? (
                        <button
                          type="button"
                          disabled={sendingReply || !replyDraft.trim()}
                          onClick={() => void handleSendReply(true)}
                          className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-500/12 px-3.5 text-xs font-semibold text-teal-300 hover:bg-teal-500/20 disabled:opacity-50"
                        >
                          <Heart className="h-3.5 w-3.5" />
                          Like &amp; Reply
                        </button>
                      ) : null}

                      <button
                        type="button"
                        disabled={sendingReply || !replyDraft.trim()}
                        onClick={() => void handleSendReply(false)}
                        className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-600 px-5 text-xs font-semibold text-white shadow-md shadow-teal-600/20 hover:bg-teal-500 disabled:opacity-50"
                      >
                        {sendingReply ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Send Reply
                      </button>
                    </div>
                  </div>

                  {/* Internal Note */}
                  <div className="flex gap-2 rounded-xl bg-[var(--bg-subtle)]/35 p-2.5">
                    <input
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Private team note (never posted publicly)..."
                      className="flex-1 bg-transparent px-1 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCommentAction("note")}
                      className="rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold hover:text-teal-300"
                    >
                      Save Note
                    </button>
                  </div>
                </motion.div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ───────────────────── TAB 2: WORKFLOW & SCENARIOS ───────────────────── */}
      {tab === "workflow" && config ? (
        <div className="space-y-4">
          {/* Visual Pipeline Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-500/25 bg-[var(--bg-surface)] p-4 text-xs">
            {[
              { step: "1. Sync", desc: "FB · IG · YT Comments" },
              { step: "2. Rules", desc: "Instant Keyword Overrides" },
              { step: "3. Gemini AI", desc: "Intent, Sentiment & Reply" },
              { step: "4. Execute", desc: "Reply / Like / Hide / Escalate" },
            ].map((node, idx) => (
              <React.Fragment key={node.step}>
                <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)]/55 px-3 py-2">
                  <span className="font-bold text-teal-400">{node.step}</span>
                  <span className="text-[var(--text-muted)]">{node.desc}</span>
                </div>
                {idx < 3 ? (
                  <ArrowRight className="hidden h-4 w-4 text-[var(--text-muted)] sm:block" />
                ) : null}
              </React.Fragment>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Platforms + Scenario Matrix */}
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div>
                <h2 className="font-display text-sm font-bold">
                  Monitored Platforms
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Choose which platforms in {activeCollection?.name} sync comments.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {(["facebook", "instagram", "youtube"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setConfig({
                          ...config,
                          enabledPlatforms: {
                            ...config.enabledPlatforms,
                            [p]: !config.enabledPlatforms[p],
                          },
                        })
                      }
                      className={`rounded-xl border px-3 py-2.5 text-xs font-semibold capitalize transition ${
                        config.enabledPlatforms[p]
                          ? "border-teal-500/50 bg-teal-500/15 text-teal-300"
                          : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 text-[var(--text-muted)]"
                      }`}
                    >
                      {p} {config.enabledPlatforms[p] ? "ON" : "OFF"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
                <h2 className="font-display text-sm font-bold">
                  Scenario Action Matrix (Auto-Pilot Mode)
                </h2>
                {(
                  [
                    {
                      key: "autoReplyPositive",
                      label: "Auto-Reply Positive & Praise",
                      desc: "Thank fans warmly & boost thread engagement",
                    },
                    {
                      key: "autoLikePositive",
                      label: "Auto-Like Positive Comments (FB)",
                      desc: "Likes great comments automatically on Facebook",
                    },
                    {
                      key: "autoReplyQuestions",
                      label: "Auto-Reply Viewer Questions",
                      desc: "Answers contextually using your post caption",
                    },
                    {
                      key: "autoReplyLeads",
                      label: "Auto-Reply Sales & Lead Inquiries",
                      desc: "Replies fast & invites viewer to DM",
                    },
                    {
                      key: "autoReplyComplaints",
                      label: "Auto-Reply Complaints",
                      desc: "Recommended OFF so humans review complaints first",
                    },
                    {
                      key: "autoHideSpam",
                      label: "Auto-Hide Spam / Scam Links (FB & IG)",
                      desc: "Silently hides promo links & crypto scams",
                    },
                    {
                      key: "autoIgnoreTrolls",
                      label: "Auto-Ignore Trolls / Hate Bait",
                      desc: "Marks skipped so AI never argues publicly",
                    },
                    {
                      key: "autoHideTrolls",
                      label: "Auto-Hide Trolls (FB & IG)",
                      desc: "Also hides abusive/troll comments publicly",
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-3 py-2.5"
                  >
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {item.label}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {item.desc}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(config[item.key])}
                      onChange={(e) =>
                        setConfig({ ...config, [item.key]: e.target.checked })
                      }
                      className="h-4 w-4 shrink-0 accent-teal-500"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* AI Voice + Guardrails + Safety Pacing */}
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <h2 className="font-display text-sm font-bold">
                AI Personality &amp; Guardrails
              </h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Reply Language Mode
                  </label>
                  <select
                    value={config.replyLanguageMode}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        replyLanguageMode: e.target.value as LanguageMode,
                      })
                    }
                    className="min-h-[40px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                  >
                    <option value="match_comment">Auto-Match Viewer Language</option>
                    <option value="Hindi">Always Hindi (Devanagari)</option>
                    <option value="Hinglish">Always Hinglish</option>
                    <option value="English">Always English</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Default Tone
                  </label>
                  <select
                    value={config.replyTone}
                    onChange={(e) =>
                      setConfig({ ...config, replyTone: e.target.value })
                    }
                    className="min-h-[40px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                  >
                    {TONE_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Extra Brand Instructions (optional)
                </label>
                <textarea
                  rows={3}
                  value={config.customSystemPrompt}
                  onChange={(e) =>
                    setConfig({ ...config, customSystemPrompt: e.target.value })
                  }
                  placeholder="e.g. Never quote prices publicly, ask people to DM for business inquiries, keep replies respectful..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-xs outline-none focus:border-teal-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Signature (optional)
                  </label>
                  <input
                    value={config.signature}
                    onChange={(e) =>
                      setConfig({ ...config, signature: e.target.value })
                    }
                    placeholder="e.g. — Team Bihar Chalo"
                    className="min-h-[40px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Max Reply Chars ({config.maxReplyLengthChars})
                  </label>
                  <input
                    type="range"
                    min={80}
                    max={600}
                    value={config.maxReplyLengthChars}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        maxReplyLengthChars: Number(e.target.value),
                      })
                    }
                    className="w-full accent-teal-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)]/40 p-3 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.includeEmojis}
                    onChange={(e) =>
                      setConfig({ ...config, includeEmojis: e.target.checked })
                    }
                    className="h-4 w-4 accent-teal-500"
                  />
                  Include natural emojis
                </label>
                <span className="text-[var(--text-muted)]">
                  Min AI Confidence: <strong>{config.minConfidenceForAuto}%</strong>
                </span>
              </div>

              <input
                type="range"
                min={40}
                max={95}
                value={config.minConfidenceForAuto}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    minConfidenceForAuto: Number(e.target.value),
                  })
                }
                className="w-full accent-teal-500"
              />

              {/* Rate Limits & Quiet Hours */}
              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
                <h2 className="flex items-center gap-1.5 font-display text-sm font-bold">
                  <ShieldCheck className="h-4 w-4 text-teal-400" />
                  Anti-Spam Safety &amp; Quiet Hours
                </h2>
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      Sync Every (min)
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={1440}
                      value={config.pollIntervalMinutes}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          pollIntervalMinutes: Number(e.target.value),
                        })
                      }
                      className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      Max / Run
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={config.maxAutoRepliesPerRun}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          maxAutoRepliesPerRun: Number(e.target.value),
                        })
                      }
                      className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      Max / Hour
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={200}
                      value={config.maxRepliesPerHour}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          maxRepliesPerHour: Number(e.target.value),
                        })
                      }
                      className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={config.quietHoursEnabled}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        quietHoursEnabled: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-teal-500"
                  />
                  Pause Auto-Replies during Quiet Hours
                </label>

                {config.quietHoursEnabled ? (
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                        Start Time
                      </label>
                      <input
                        type="time"
                        value={config.quietHoursStart}
                        onChange={(e) =>
                          setConfig({ ...config, quietHoursStart: e.target.value })
                        }
                        className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                        End Time
                      </label>
                      <input
                        type="time"
                        value={config.quietHoursEnd}
                        onChange={(e) =>
                          setConfig({ ...config, quietHoursEnd: e.target.value })
                        }
                        className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 outline-none"
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                disabled={savingConfig}
                onClick={() =>
                  void saveConfigPatch(config, "Workflow settings saved!")
                }
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-xs font-bold text-white shadow-md shadow-teal-600/20 hover:bg-teal-500 disabled:opacity-50"
              >
                {savingConfig ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Workflow Settings
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ───────────────────── TAB 3: KEYWORD RULES & TEMPLATES ───────────────────── */}
      {tab === "rules" && config ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Keyword Rules */}
          <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
            <div>
              <h2 className="flex items-center gap-1.5 font-display text-sm font-bold">
                <Zap className="h-4 w-4 text-amber-400" />
                Instant Keyword Rules (Zero AI Tokens)
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Rules run before Gemini AI — perfect for pricing leads, spam link blockers, collaborations &amp; greetings. Use <code>{"{author}"}</code> to personalize.
              </p>
            </div>

            {/* 1-Click Starters */}
            <div className="flex flex-wrap gap-1.5">
              {STARTER_RULES.map((sr) => (
                <button
                  key={sr.name}
                  type="button"
                  onClick={() => void addKeywordRule(sr)}
                  className="rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-300 hover:bg-teal-500/20"
                >
                  + {sr.name}
                </button>
              ))}
            </div>

            {/* Existing Rules */}
            <div className="space-y-2">
              {(config.keywordRules || []).length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--text-muted)]">
                  No rules yet — click a starter rule above or add one below!
                </p>
              ) : (
                config.keywordRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[var(--text-primary)]">
                          {rule.name}
                        </span>
                        <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-teal-300">
                          {rule.action}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {rule.hitsCount || 0} hits
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) =>
                            void saveConfigPatch({
                              keywordRules: config.keywordRules.map((r) =>
                                r.id === rule.id
                                  ? { ...r, enabled: e.target.checked }
                                  : r
                              ),
                            })
                          }
                          className="h-4 w-4 accent-teal-500"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void saveConfigPatch(
                              {
                                keywordRules: config.keywordRules.filter(
                                  (r) => r.id !== rule.id
                                ),
                              },
                              "Rule removed"
                            )
                          }
                          className="text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Keywords ({rule.matchMode}): {rule.keywords.join(", ")}
                    </p>
                    {rule.replyTemplate ? (
                      <p className="mt-1 italic text-[var(--text-secondary)]">
                        &ldquo;{rule.replyTemplate}&rdquo;
                      </p>
                    ) : null}
                  </div>
                ))
              )}
            </div>

            {/* New Rule Form */}
            <form
              onSubmit={handleCreateRule}
              className="space-y-3 border-t border-[var(--border-subtle)] pt-4"
            >
              <p className="text-xs font-bold">Add Custom Rule</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  required
                  value={newRuleName}
                  onChange={(e) => setNewRuleName(e.target.value)}
                  placeholder="Rule name (e.g. Link Request)"
                  className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                />
                <input
                  required
                  value={newRuleKeywords}
                  onChange={(e) => setNewRuleKeywords(e.target.value)}
                  placeholder="Keywords (comma separated)"
                  className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={newRuleAction}
                  onChange={(e) =>
                    setNewRuleAction(e.target.value as KeywordRule["action"])
                  }
                  className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                >
                  <option value="reply">Auto-Reply</option>
                  <option value="hide">Auto-Hide (FB/IG)</option>
                  <option value="skip">Skip / Ignore</option>
                  <option value="escalate">Escalate to Human</option>
                </select>
                <select
                  value={newRuleMatchMode}
                  onChange={(e) =>
                    setNewRuleMatchMode(e.target.value as KeywordRule["matchMode"])
                  }
                  className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                >
                  <option value="contains">Contains phrase</option>
                  <option value="exact">Exact match</option>
                </select>
              </div>
              {newRuleAction === "reply" ? (
                <textarea
                  rows={2}
                  value={newRuleTemplate}
                  onChange={(e) => setNewRuleTemplate(e.target.value)}
                  placeholder="Reply template (supports {author})..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-xs outline-none"
                />
              ) : null}
              <button
                type="submit"
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Rule
              </button>
            </form>
          </div>

          {/* Quick Reply Templates */}
          <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
            <div>
              <h2 className="font-display text-sm font-bold">
                Quick Reply Templates
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                1-click responses inside the Smart Inbox composer.
              </p>
            </div>

            <div className="space-y-2">
              {(config.quickTemplates || []).map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{tpl.title}</span>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {tpl.category}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void saveConfigPatch(
                            {
                              quickTemplates: config.quickTemplates.filter(
                                (t) => t.id !== tpl.id
                              ),
                            },
                            "Template removed"
                          )
                        }
                        className="text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-[var(--text-secondary)]">{tpl.text}</p>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleCreateTemplate}
              className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4"
            >
              <p className="text-xs font-bold">New Quick Template</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={newTplTitle}
                  onChange={(e) => setNewTplTitle(e.target.value)}
                  placeholder="Title"
                  className="min-h-[38px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                />
                <input
                  value={newTplCategory}
                  onChange={(e) => setNewTplCategory(e.target.value)}
                  placeholder="Category"
                  className="min-h-[38px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
                />
              </div>
              <textarea
                required
                rows={3}
                value={newTplText}
                onChange={(e) => setNewTplText(e.target.value)}
                placeholder="Template message..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-xs outline-none"
              />
              <button
                type="submit"
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Save Template
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* ───────────────────── TAB 4: LIVE SIMULATOR ───────────────────── */}
      {tab === "simulator" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <form
            onSubmit={handleSimulate}
            className="space-y-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-6"
          >
            <div>
              <h2 className="flex items-center gap-1.5 font-display text-sm font-bold">
                <FlaskConical className="h-4 w-4 text-teal-400" />
                Test Any Comment Scenario Safely
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Simulates your exact Keyword Rules + Gemini AI brain — nothing is posted publicly.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Praise", text: "Bhai kya zabardast video banaya hai! Maza aa gaya 🔥" },
                { label: "Price Lead", text: "Price kya hai sir? DM details please" },
                { label: "Question", text: "Where can I learn this step by step? Any tutorial link?" },
                { label: "Complaint", text: "This didn't work for me at all, very disappointed!" },
                { label: "Spam", text: "Earn 50000 daily! WhatsApp me or join telegram link fast!" },
              ].map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => setSimComment(s.text)}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-teal-500/40 hover:text-teal-300"
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={simPlatform}
                onChange={(e) =>
                  setSimPlatform(e.target.value as PublishTargetPlatform)
                }
                className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
              >
                <option value="facebook">Facebook</option>
                <option value="instagram">Instagram</option>
                <option value="youtube">YouTube</option>
              </select>
              <input
                value={simAuthor}
                onChange={(e) => setSimAuthor(e.target.value)}
                placeholder="Viewer name"
                className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
              />
            </div>

            <input
              value={simCaption}
              onChange={(e) => setSimCaption(e.target.value)}
              placeholder="Original post caption context (optional)"
              className="min-h-[40px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-xs outline-none"
            />

            <textarea
              required
              rows={4}
              value={simComment}
              onChange={(e) => setSimComment(e.target.value)}
              placeholder="Type or pick any sample comment..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-sm outline-none focus:border-teal-500"
            />

            <button
              type="submit"
              disabled={simRunning}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-50"
            >
              {simRunning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Run AI Workflow Simulation
            </button>
          </form>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-6">
            {!simResult ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center text-xs text-[var(--text-muted)]">
                <Bot className="h-8 w-8 text-teal-400/60" />
                <p className="mt-2 font-semibold text-[var(--text-secondary)]">
                  Simulation output will appear here
                </p>
                <p className="mt-1 max-w-xs">
                  Verify exact tone, language matching, spam blocking &amp; lead handling before flipping Auto-Pilot ON.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${
                      SENTIMENT_STYLES[simResult.sentiment] || SENTIMENT_STYLES.neutral
                    }`}
                  >
                    {simResult.sentiment}
                  </span>
                  <span className="rounded-full bg-teal-500/15 px-2.5 py-1 text-[11px] font-bold uppercase text-teal-300">
                    Action: {simResult.suggestedAction.replace("_", " ")}
                  </span>
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-semibold">
                    {simResult.confidence}% confidence
                  </span>
                  {simResult.matchedRuleName ? (
                    <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300">
                      Rule: {simResult.matchedRuleName}
                    </span>
                  ) : null}
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-subtle)]/45 p-3 text-center text-xs">
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Intent</p>
                    <p className="font-semibold capitalize">
                      {simResult.intent.replace("_", " ")}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Priority</p>
                    <p className="font-semibold uppercase">{simResult.priority}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Language</p>
                    <p className="font-semibold">{simResult.languageDetected}</p>
                  </div>
                </div>

                <div className="rounded-xl border border-teal-500/30 bg-teal-500/8 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-teal-300">
                    Drafted Reply
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)]">
                    {simResult.suggestedReply || "(No public reply — action is hide/skip/escalate)"}
                  </p>
                </div>

                {simResult.alternateReplies?.length ? (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                      Alternate Options
                    </p>
                    {simResult.alternateReplies.map((alt, i) => (
                      <p
                        key={i}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-2.5 text-xs text-[var(--text-secondary)]"
                      >
                        {alt}
                      </p>
                    ))}
                  </div>
                ) : null}

                <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                  {simResult.suggestedAction === "escalate" ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  {simResult.reason}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Tiny Footer Indicator */}
      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1">
          <Check className="h-3 w-3 text-teal-400" />
          100% isolated to {activeCollection?.name || "active collection"} (FB · IG · YT)
        </span>
        <span>
          Mode:{" "}
          <strong className="uppercase text-[var(--text-secondary)]">
            {config?.mode?.replace("_", " ") || "loading"}
          </strong>
        </span>
      </div>
    </div>
  );
}
