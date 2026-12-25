"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Archive,
  BookmarkPlus,
  CheckCircle2,
  Eye,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic2,
  PenSquare,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { useConfirmDelete } from "@frontend/components/layout/ConfirmDeleteProvider";
import { useConfirmPublish } from "@frontend/components/layout/ConfirmPublishProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import { DwellAnalyticsPanel } from "@frontend/components/studio/DwellAnalyticsPanel";
import { GenerationProgress } from "@frontend/components/studio/GenerationProgress";
import { MobileFeedPreview } from "@frontend/components/studio/MobileFeedPreview";
import { PostEditor } from "@frontend/components/studio/PostEditor";
import { StudioControls } from "@frontend/components/studio/StudioControls";
import {
  VideoStudioCard,
  type ReelRenderStatus,
} from "@frontend/components/studio/VideoStudioCard";
import { VisualStudioCard } from "@frontend/components/studio/VisualStudioCard";
import { PlatformPublishSelector } from "@frontend/components/shared/PlatformPublishSelector";
import { PublishOutcomesList } from "@frontend/components/shared/PublishOutcomesList";
import { AI_MODELS, type PublishTargetPlatform } from "@shared/constants";
import { apiFetch } from "@frontend/lib/apiClient";
import type {
  BrandVoiceDTO,
  ExtractedUrlPostDTO,
  GeneratedPostDTO,
  PlatformPublishOutcome,
  RefineAction,
  StudioGenerateInput,
} from "@shared/types";

const DEFAULT_INPUT: StudioGenerateInput = {
  mode: "idea",
  inputRaw: "",
  postUrl: "",
  platform: "facebook",
  language: "English",
  tone: "Sharp & Conversational",
  length: "medium",
  framework: "Auto-Rotate",
  brandVoiceId: undefined,
  customKeywords: [],
  generateImage: true,
  imageStyle: "Editorial Photography",
  aspectRatio: "9:16",
  imageModel: AI_MODELS.imageDefault,
  autoGenerateVideo: true,
};

function StudioWorkspaceInner() {
  const searchParams = useSearchParams();
  const postIdFromUrl = searchParams.get("postId");
  const fromTrend = searchParams.get("fromTrend");
  const { toast } = useToast();
  const { confirmDelete } = useConfirmDelete();
  const { confirmPublish } = useConfirmPublish();
  const { activeCollection, refreshCollections } = useCollections();

  const [input, setInput] = useState<StudioGenerateInput>(DEFAULT_INPUT);
  const [customKeywordsText, setCustomKeywordsText] = useState("");
  const [voices, setVoices] = useState<BrandVoiceDTO[]>([]);
  const [vaultCounts, setVaultCounts] = useState({ total: 0, ready: 0, posted: 0 });
  const [activePost, setActivePost] = useState<GeneratedPostDTO | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isExtractingUrl, setIsExtractingUrl] = useState(false);
  const [extractedSource, setExtractedSource] =
    useState<ExtractedUrlPostDTO | null>(null);
  const [progressStep, setProgressStep] = useState(0);
  const [pipelineErrorStep, setPipelineErrorStep] = useState<number | null>(null);
  const [pipelineWarning, setPipelineWarning] = useState<{
    step: number;
    message: string;
  } | null>(null);
  const [isRefining, setIsRefining] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [highlightedKeyword, setHighlightedKeyword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [publishPlatforms, setPublishPlatforms] = useState<PublishTargetPlatform[]>(
    activeCollection?.publishPlatforms?.length
      ? activeCollection.publishPlatforms
      : ["facebook", "instagram", "youtube"]
  );
  const [reelStatus, setReelStatus] = useState<ReelRenderStatus>({
    stage: "idle",
    progress: 0,
    message: "",
  });
  const [workspaceTab, setWorkspaceTab] = useState<
    "editor" | "visual" | "video" | "preview"
  >("editor");

  useEffect(() => {
    Promise.all([
      apiFetch("/api/voices").then((r) => r.json()),
      apiFetch("/api/vault").then((r) => r.json()),
    ])
      .then(([vData, vaultData]) => {
        if (Array.isArray(vData.voices)) setVoices(vData.voices);
        if (Array.isArray(vaultData.posts)) {
          const all = vaultData.posts as GeneratedPostDTO[];
          setVaultCounts({
            total: all.length,
            ready: all.filter((p) => p.status === "ready").length,
            posted: all.filter((p) => p.status === "posted").length,
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!activeCollection || postIdFromUrl) return;
    setInput((prev) => ({
      ...prev,
      language: activeCollection.defaultLanguage || prev.language,
      platform: activeCollection.defaultPlatform || prev.platform,
    }));
    if (activeCollection.publishPlatforms?.length) {
      setPublishPlatforms(activeCollection.publishPlatforms);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCollection?._id]);

  useEffect(() => {
    if (!postIdFromUrl) return;
    apiFetch(`/api/vault/${postIdFromUrl}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.post) {
          setActivePost(data.post);
          setInput((prev) => ({
            ...prev,
            inputRaw: data.post.inputRaw || prev.inputRaw,
            platform: data.post.platform || prev.platform,
            language: data.post.language || prev.language,
            tone: data.post.tone || prev.tone,
            imageStyle: data.post.imageStyle || prev.imageStyle,
            aspectRatio: data.post.aspectRatio || prev.aspectRatio,
          }));
        }
      })
      .catch(() => {});
  }, [postIdFromUrl]);

  useEffect(() => {
    if (!fromTrend || typeof window === "undefined") return;
    let active = true;
    const applyTrendPrefill = async () => {
      await Promise.resolve();
      if (!active) return;
      try {
        const raw = window.sessionStorage.getItem("postlok_studio_prefill");
        if (!raw) return;
        const parsed = JSON.parse(raw) as {
          headline?: string;
          source?: string;
          url?: string;
          area?: string;
          lang?: "en" | "hi";
          hook?: string;
          shortCaption?: string;
          videoAngle?: string;
          contextNotes?: string;
        };
        if (!parsed.headline) return;

        const lines = [
          parsed.headline,
          parsed.source ? `Source: ${parsed.source}${parsed.area ? ` (${parsed.area})` : ""}` : "",
          parsed.hook ? `Viral Hook: ${parsed.hook}` : "",
          parsed.shortCaption ? `Angle: ${parsed.shortCaption}` : "",
          parsed.videoAngle ? `Reel Script Angle: ${parsed.videoAngle}` : "",
          parsed.contextNotes ? parsed.contextNotes : "",
        ].filter(Boolean);

        setInput((prev) => ({
          ...prev,
          mode: "idea",
          inputRaw: lines.join("\n"),
          postUrl: "",
          language: parsed.lang === "hi" ? "Hindi" : "English",
        }));
        window.sessionStorage.removeItem("postlok_studio_prefill");
        toast({
          title: "Loaded Local Trend into Studio",
          description: parsed.headline,
          kind: "success",
        });
      } catch {
        // Ignore malformed trend handoff payload
      }
    };
    void applyTrendPrefill();
    return () => {
      active = false;
    };
  }, [fromTrend, toast]);

  const handleExtractUrl = async (url: string) => {
    if (!url.trim()) return;
    setIsExtractingUrl(true);
    try {
      const res = await apiFetch("/api/studio/extract-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = (await res.json()) as {
        extracted?: ExtractedUrlPostDTO;
        error?: string;
      };
      if (!res.ok || !data.extracted) {
        throw new Error(data.error || "Could not extract post from link.");
      }
      setExtractedSource(data.extracted);
      setInput((prev) => ({
        ...prev,
        inputRaw: data.extracted!.text,
        postUrl: data.extracted!.url,
      }));
      if (data.extracted.analysis?.extractedKeywords?.length && !customKeywordsText.trim()) {
        setCustomKeywordsText(data.extracted.analysis.extractedKeywords.join(", "));
      }
      toast({
        title: `Extracted ${data.extracted.platform.toUpperCase()} post`,
        description: data.extracted.analysis
          ? `Worthiness ${data.extracted.analysis.worthinessScore}/100 · ${data.extracted.analysis.coreTopic}`
          : `Loaded ${data.extracted.text.length} chars via ${data.extracted.provider}`,
        kind: "success",
      });
    } catch (err) {
      toast({
        title: "Link extraction failed",
        description: err instanceof Error ? err.message : "Could not read link",
        kind: "error",
      });
    } finally {
      setIsExtractingUrl(false);
    }
  };

  const handleGenerate = async () => {
    const hasPayload =
      input.mode === "url"
        ? Boolean(input.postUrl?.trim() || input.inputRaw.trim())
        : Boolean(input.inputRaw.trim());
    if (!hasPayload) return;
    setIsGenerating(true);
    setProgressStep(0);
    setPipelineErrorStep(null);
    setPipelineWarning(null);
    setHighlightedKeyword(null);
    const jobId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `job-${Date.now()}`;

    let latestObservedStep = 0;
    const abortCtrl = new AbortController();
    const requestTimeout = setTimeout(() => {
      abortCtrl.abort(
        new Error("Studio generation timed out after 7 minutes. Please try again.")
      );
    }, 420_000);

    setReelStatus({
      stage: "scenes",
      progress: 4,
      message: "Stage 1/5: Checking last 15 posts in MongoDB for uniqueness...",
    });

    const pollTimer = setInterval(async () => {
      try {
        const pRes = await apiFetch(
          `/api/studio/generate?jobId=${encodeURIComponent(jobId)}`,
          { cache: "no-store" }
        );
        const pData = await pRes.json();
        const prog = pData?.progress;
        if (prog) {
          const nextStep = prog.step ?? 0;
          latestObservedStep = nextStep;
          setProgressStep(nextStep);
          if (prog.error) {
            setPipelineErrorStep(nextStep);
          }
          if (prog.warning) {
            setPipelineWarning({ step: nextStep >= 3 ? 4 : 2, message: prog.warning });
          }
          setReelStatus({
            stage: prog.error
              ? "error"
              : prog.done
                ? "done"
                : nextStep >= 4
                  ? "rendering"
                  : nextStep >= 3
                    ? "audio"
                    : "scenes",
            progress: prog.progressPct ?? 6,
            message: prog.message || "Running AI & FFmpeg pipeline...",
          });
        }
      } catch {
        // ignore transient poll glitch
      }
    }, 650);

    try {
      const customKeywords = customKeywordsText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);

      const res = await apiFetch("/api/studio/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortCtrl.signal,
        body: JSON.stringify({ ...input, customKeywords, jobId }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate post");
      }

      setProgressStep(5);
      setActivePost(data.post);
      if (data.extractedSource) {
        setExtractedSource(data.extractedSource as ExtractedUrlPostDTO);
      }
      if (data.savedToDatabase) {
        setVaultCounts((c) => ({ ...c, total: c.total + 1, ready: c.ready + 1 }));
      }
      if (data.imageWarning || data.videoWarning) {
        setPipelineWarning({
          step: data.videoWarning ? 4 : 2,
          message: data.videoWarning || data.imageWarning,
        });
      }
      if (data.post?.videoUrl) {
        setReelStatus({
          stage: "done",
          progress: 100,
          message: `Complete! 5 Cloudflare scenes + synced ${data.post.language} audio + 9:16 FFmpeg MP4 ready.`,
        });
        setWorkspaceTab("video");
      } else {
        setReelStatus({
          stage: "done",
          progress: 100,
          message: "Complete! Post copy & visuals ready.",
        });
      }

      if (data.imageWarning || data.videoWarning) {
        toast({
          title: "Post crafted (with warning)",
          description: data.videoWarning || data.imageWarning,
          kind: "info",
        });
      } else {
        toast({
          title: data.post?.videoUrl
            ? "Post, 5 Scenes & FFmpeg 9:16 MP4 Ready!"
            : "Post & visual ready",
          description: data.savedToDatabase
            ? `Saved to Vault via ${data.writerModelUsed}`
            : `Generated via ${data.writerModelUsed}`,
          kind: "success",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed";
      setPipelineErrorStep((prev) => prev ?? latestObservedStep);
      setReelStatus({
        stage: "error",
        progress: Math.max(12, progressStep * 20),
        message: msg,
      });
      toast({
        title: "Generation failed",
        description: msg,
        kind: "error",
      });
    } finally {
      clearTimeout(requestTimeout);
      clearInterval(pollTimer);
      setIsGenerating(false);
    }
  };

  const handleRefine = async (action: RefineAction) => {
    if (!activePost) return;
    setIsRefining(true);
    try {
      const res = await apiFetch("/api/studio/refine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: activePost._id,
          action,
          platform: activePost.platform,
          language: activePost.language,
          hookLine: activePost.hookLine,
          postBody: activePost.postBody,
          engagementCta: activePost.engagementCta,
          alternateHooks: activePost.alternateHooks,
          whyItWorks: activePost.analytics?.whyItWorks,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Refinement failed");

      setActivePost((prev) =>
        prev
          ? {
              ...prev,
              hookLine: data.hookLine,
              postBody: data.postBody,
              engagementCta: data.engagementCta,
              alternateHooks: data.alternateHooks,
              analytics: data.analytics,
            }
          : null
      );
      toast({ title: "Post refined", kind: "success" });
    } catch (err) {
      toast({
        title: "Refinement error",
        description: err instanceof Error ? err.message : "Failed",
        kind: "error",
      });
    } finally {
      setIsRefining(false);
    }
  };

  const handleUpdateFields = (
    patch: Partial<
      Pick<
        GeneratedPostDTO,
        | "hookLine"
        | "postBody"
        | "engagementCta"
        | "hashtags"
        | "youtubeTitle"
        | "youtubeDescription"
        | "youtubeTags"
        | "instagramHashtags"
      >
    >
  ) => {
    if (!activePost) return;
    setActivePost({ ...activePost, ...patch });
  };

  const handleRegenerateImage = async (opts: {
    imagePrompt: string;
    imageStyle: StudioGenerateInput["imageStyle"];
    aspectRatio: StudioGenerateInput["aspectRatio"];
    imageModel: StudioGenerateInput["imageModel"];
    tweakInstruction?: string;
  }) => {
    if (!activePost) return;
    setIsGeneratingImage(true);
    try {
      const res = await apiFetch("/api/studio/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: activePost._id,
          ...opts,
          hookContext: activePost.hookLine,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Image generation failed");

      setActivePost((prev) =>
        prev
          ? {
              ...prev,
              imageUrl: data.imageUrl,
              imagePrompt: opts.imagePrompt,
              imageStyle: opts.imageStyle,
              aspectRatio: opts.aspectRatio,
              imageModelUsed: data.modelUsed,
            }
          : null
      );
      toast({
        title: "Visual updated",
        description: `Rendered with ${data.modelUsed}`,
        kind: "success",
      });
    } catch (err) {
      toast({
        title: "Visual error",
        description: err instanceof Error ? err.message : "Failed",
        kind: "error",
      });
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleSaveEdits = async (): Promise<GeneratedPostDTO | null> => {
    if (!activePost) return null;
    try {
      const isTemp = activePost._id.startsWith("temp-");
      const res = await apiFetch(
        isTemp ? "/api/vault" : `/api/vault/${activePost._id}`,
        {
          method: isTemp ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...activePost,
            _id: undefined,
            status: activePost.status === "posted" ? "posted" : "ready",
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setActivePost(data.post);
      toast({ title: "Saved to Content Vault", kind: "success" });
      return data.post as GeneratedPostDTO;
    } catch (err) {
      toast({
        title: "Could not save",
        description: err instanceof Error ? err.message : "Failed",
        kind: "error",
      });
      return null;
    }
  };

  const summarizeOutcomes = (outcomes?: PlatformPublishOutcome[]): string => {
    if (!Array.isArray(outcomes) || outcomes.length === 0) return "";
    return outcomes
      .map((o) =>
        o.ok
          ? `${o.platform.toUpperCase()}: Posted`
          : `${o.platform.toUpperCase()}: ${o.error || "Failed"}`
      )
      .join(" · ");
  };

  const handlePublishToPlatforms = () => {
    if (!activePost) return;
    if (publishPlatforms.length === 0) {
      toast({ title: "Select at least one platform to publish", kind: "info" });
      return;
    }
    confirmPublish({
      title: "Review & Confirm Publish",
      description:
        "Studio never auto-posts. Review your target account, platforms, and hook before publishing.",
      platforms: publishPlatforms,
      hookLine: activePost.hookLine,
      youtubeTitle: activePost.youtubeTitle,
      mediaLabel: activePost.videoUrl
        ? "Post + 9:16 FFmpeg MP4 Reel"
        : activePost.imageUrl
          ? "Post + Generated Visual"
          : "Text Post",
      onReviewPreview: () => setWorkspaceTab("preview"),
      onConfirm: async () => {
        setIsPublishing(true);
        try {
          const saved = await handleSaveEdits();
          const targetId = saved?._id || activePost._id;
          if (targetId.startsWith("temp-")) {
            throw new Error("Save the post to MongoDB first before publishing.");
          }

          const res = await apiFetch(`/api/vault/${targetId}/publish`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ platforms: publishPlatforms }),
          });
          const data = (await res.json()) as {
            post?: GeneratedPostDTO;
            outcomes?: PlatformPublishOutcome[];
            error?: string;
          };
          if (data.post) setActivePost(data.post);
          if (!res.ok) throw new Error(data.error || "Publish failed");

          setVaultCounts((c) => ({ ...c, posted: c.posted + 1 }));
          void refreshCollections();
          const summary = summarizeOutcomes(data.outcomes);
          const anyFailed = data.outcomes?.some((o) => !o.ok);
          toast({
            title: anyFailed
              ? "Published with partial warnings"
              : "Published to Selected Platforms",
            description: summary || `Post ID: ${targetId}`,
            kind: anyFailed ? "info" : "success",
          });
        } catch (err) {
          toast({
            title: "Publish failed",
            description: err instanceof Error ? err.message : "Error",
            kind: "error",
          });
          throw err;
        } finally {
          setIsPublishing(false);
        }
      },
    });
  };

  const handleVideoPlanChange = (patch: Partial<GeneratedPostDTO>) => {
    setActivePost((prev) => (prev ? { ...prev, ...patch } : null));
  };

  const handlePublishVideoToPlatforms = async (
    videoUrl: string,
    platforms: PublishTargetPlatform[]
  ) => {
    if (!activePost) return;
    if (platforms.length === 0) {
      toast({ title: "Select at least one platform to publish", kind: "info" });
      return;
    }
    confirmPublish({
      title: "Review & Confirm 9:16 Reel Publish",
      description:
        "Studio requires your confirmation before posting this 9:16 MP4 Reel live.",
      platforms,
      hookLine: activePost.hookLine,
      youtubeTitle: activePost.youtubeTitle,
      mediaLabel: "9:16 FFmpeg MP4 Reel",
      onReviewPreview: () => setWorkspaceTab("preview"),
      onConfirm: async () => {
        setIsPublishing(true);
        try {
          const saved = await handleSaveEdits();
          const targetId = saved?._id || activePost._id;
          if (targetId.startsWith("temp-")) {
            throw new Error(
              "Save the post to MongoDB first before publishing the video."
            );
          }

          const res = await apiFetch(`/api/vault/${targetId}/publish-video`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ videoUrl, platforms }),
          });
          const data = (await res.json()) as {
            post?: GeneratedPostDTO;
            outcomes?: PlatformPublishOutcome[];
            error?: string;
          };
          if (data.post) setActivePost(data.post);
          if (!res.ok) throw new Error(data.error || "Video publish failed");

          setVaultCounts((c) => ({ ...c, posted: c.posted + 1 }));
          void refreshCollections();
          const summary = summarizeOutcomes(data.outcomes);
          const anyFailed = data.outcomes?.some((o) => !o.ok);
          toast({
            title: anyFailed
              ? "Reel published with partial warnings"
              : "9:16 MP4 Reel Published!",
            description: summary || `Video published`,
            kind: anyFailed ? "info" : "success",
          });
        } catch (err) {
          toast({
            title: "Video publish failed",
            description: err instanceof Error ? err.message : "Error",
            kind: "error",
          });
          throw err;
        } finally {
          setIsPublishing(false);
        }
      },
    });
  };

  const handleDeleteActivePost = async () => {
    if (!activePost) return;
    if (activePost._id.startsWith("temp-")) {
      setActivePost(null);
      return;
    }
    confirmDelete({
      title: "Delete This Post?",
      description:
        "This permanently deletes the post and all associated generated scenes, Reel video, and database links.",
      itemLabel: activePost.hookLine,
      details: [
        "Deletes post document from Content Vault (MongoDB)",
        "Resets any linked Analyzed Source Post",
        "Removes unreferenced generated images & MP4 Reel",
      ],
      confirmLabel: "Delete Permanently",
      onConfirm: async () => {
        setIsDeleting(true);
        try {
          const res = await apiFetch(`/api/vault/${activePost._id}`, {
            method: "DELETE",
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Delete failed");

          const wasReady = activePost.status === "ready";
          const wasPosted = activePost.status === "posted";
          setActivePost(null);
          setVaultCounts((c) => ({
            total: Math.max(0, c.total - 1),
            ready: wasReady ? Math.max(0, c.ready - 1) : c.ready,
            posted: wasPosted ? Math.max(0, c.posted - 1) : c.posted,
          }));
          void refreshCollections();
          toast({ title: "Post deleted from database", kind: "info" });
        } catch (err) {
          toast({
            title: "Delete failed",
            description: err instanceof Error ? err.message : "Error",
            kind: "error",
          });
          throw err;
        } finally {
          setIsDeleting(false);
        }
      },
    });
  };

  const handleCopyFullPost = async () => {
    if (!activePost) return;
    const text = [
      activePost.hookLine,
      activePost.postBody,
      activePost.engagementCta,
      (activePost.hashtags || []).join(" "),
    ]
      .filter(Boolean)
      .join("\n\n");
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast({ title: "Copied full post to clipboard", kind: "success" });
  };

  const selectedVoice = voices.find(
    (v) => v._id === (activePost?.brandVoiceId || input.brandVoiceId)
  );

  return (
    <div className="space-y-5">
      {/* Page Header + Dynamic Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            Content Studio
            <ActiveCollectionBadge />
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Human-written, high-dwell social posts with anti-repetition memory &amp; bespoke visuals.
          </p>
        </div>

        {activePost ? (
          <div className="flex flex-wrap items-center gap-2">
            <PlatformPublishSelector
              selected={publishPlatforms}
              onChange={setPublishPlatforms}
              publishResults={activePost.publishResults}
              hasVideo={Boolean(activePost.videoUrl)}
              compact
            />

            <button
              type="button"
              disabled={isDeleting || isPublishing}
              onClick={() => void handleDeleteActivePost()}
              className="flex min-h-[44px] items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-400 shadow-sm transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              {isDeleting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Delete
            </button>

            <button
              type="button"
              onClick={handleSaveEdits}
              className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] shadow-sm transition hover:border-teal-500/40"
            >
              <BookmarkPlus className="h-4 w-4 text-teal-400" />
              Save Edits
            </button>

            <button
              type="button"
              disabled={isPublishing}
              onClick={handlePublishToPlatforms}
              className="flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white shadow-sm shadow-teal-500/20 transition hover:bg-teal-500 disabled:opacity-50"
            >
              {isPublishing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Publish ({publishPlatforms.map((p) => p.toUpperCase()).join(" + ")})
            </button>
          </div>
        ) : null}
      </div>

      {/* Dynamic Studio Overview Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Link
          href="/vault"
          className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-4 py-3.5 shadow-[0_2px_12px_-6px_rgba(0,0,0,0.28)] transition hover:-translate-y-0.5 hover:border-teal-500/35"
        >
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--text-muted)]">Saved in Vault</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums">{vaultCounts.total}</p>
          </div>
          <Archive className="h-4 w-4 shrink-0 text-teal-400" />
        </Link>

        <Link
          href="/vault"
          className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-4 py-3.5 shadow-[0_2px_12px_-6px_rgba(0,0,0,0.28)] transition hover:-translate-y-0.5 hover:border-teal-500/35"
        >
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--text-muted)]">Ready to Post</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums">{vaultCounts.ready}</p>
          </div>
          <Sparkles className="h-4 w-4 shrink-0 text-amber-400" />
        </Link>

        <Link
          href="/vault"
          className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-4 py-3.5 shadow-[0_2px_12px_-6px_rgba(0,0,0,0.28)] transition hover:-translate-y-0.5 hover:border-teal-500/35"
        >
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--text-muted)]">Published</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums">{vaultCounts.posted}</p>
          </div>
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        </Link>

        <Link
          href="/voices"
          className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-4 py-3.5 shadow-[0_2px_12px_-6px_rgba(0,0,0,0.28)] transition hover:-translate-y-0.5 hover:border-teal-500/35"
        >
          <div className="min-w-0">
            <p className="text-[11px] text-[var(--text-muted)]">Brand Voices</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums">{voices.length}</p>
          </div>
          <Mic2 className="h-4 w-4 shrink-0 text-amber-400" />
        </Link>
      </div>

      {/* Interactive n8n Workflow Pipeline (Prompts -> 5× CF Images -> Audio -> FFmpeg MP4 + Errors) */}
      {isGenerating || reelStatus.stage !== "idle" ? (
        <GenerationProgress
          activeStep={reelStatus.stage === "done" ? 5 : progressStep}
          progressPct={reelStatus.progress}
          statusLabel={
            reelStatus.message ||
            "Running PostLok AI & FFmpeg 9:16 MP4 Pipeline..."
          }
          includeImage={input.generateImage}
          includeVideo={Boolean(input.autoGenerateVideo && input.generateImage)}
          isError={reelStatus.stage === "error"}
          errorStep={pipelineErrorStep}
          errorMessage={reelStatus.stage === "error" ? reelStatus.message : undefined}
          warningMessage={pipelineWarning?.message}
          warningStep={pipelineWarning?.step}
          onRetry={() => void handleGenerate()}
          onDismiss={() => {
            setReelStatus({ stage: "idle", progress: 0, message: "" });
            setPipelineErrorStep(null);
            setPipelineWarning(null);
          }}
        />
      ) : null}

      {activePost?.publishResults &&
      Object.keys(activePost.publishResults).length > 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Platform Publish Status
          </p>
          <PublishOutcomesList publishResults={activePost.publishResults} />
        </div>
      ) : null}

      {/* 2-Column Desktop Studio Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-5 2xl:col-span-4">
          <StudioControls
            value={input}
            customKeywordsText={customKeywordsText}
            onCustomKeywordsTextChange={setCustomKeywordsText}
            voices={voices}
            isGenerating={isGenerating}
            isExtractingUrl={isExtractingUrl}
            extractedSource={extractedSource}
            onExtractUrl={handleExtractUrl}
            onChange={(patch) => setInput((prev) => ({ ...prev, ...patch }))}
            onSubmit={handleGenerate}
          />
        </div>

        <div className="min-w-0 space-y-4 lg:col-span-7 2xl:col-span-8">
          {!activePost && !isGenerating ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-6 text-center sm:p-8">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-500/12 text-teal-400">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="font-display text-base font-semibold">
                Ready to craft something unmistakable
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                Pick a quick-start idea or paste any post on the left. PostLok checks your last 15 posts in MongoDB Atlas, weaves invisible SEO keywords, and renders a custom feed image &amp; 9:16 Reel.
              </p>
            </div>
          ) : isGenerating && !activePost ? (
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div className="h-5 w-1/3 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-24 w-full animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
              <div className="h-44 w-full animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
            </div>
          ) : activePost ? (
            <>
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setWorkspaceTab("editor")}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition ${
                    workspaceTab === "editor"
                      ? "bg-teal-500/15 text-teal-500 ring-1 ring-teal-500/30 dark:text-teal-300"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <PenSquare className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Edit &amp; Hooks</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab("visual")}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition ${
                    workspaceTab === "visual"
                      ? "bg-teal-500/15 text-teal-500 ring-1 ring-teal-500/30 dark:text-teal-300"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Visual Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab("video")}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition ${
                    workspaceTab === "video"
                      ? "bg-teal-500/15 text-teal-500 ring-1 ring-teal-500/30 dark:text-teal-300"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Film className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Video Reel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab("preview")}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition ${
                    workspaceTab === "preview"
                      ? "bg-teal-500/15 text-teal-500 ring-1 ring-teal-500/30 dark:text-teal-300"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Eye className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Preview &amp; Score</span>
                </button>
              </div>

              {workspaceTab === "editor" ? (
                <PostEditor
                  post={activePost}
                  isRefining={isRefining}
                  onUpdateFields={handleUpdateFields}
                  onRefine={handleRefine}
                  onCopyFullPost={handleCopyFullPost}
                  copied={copied}
                />
              ) : null}

              {workspaceTab === "visual" ? (
                <VisualStudioCard
                  post={activePost}
                  isGeneratingImage={isGeneratingImage}
                  onRegenerateImage={handleRegenerateImage}
                />
              ) : null}

              <div className={workspaceTab === "video" ? "" : "hidden"}>
                <VideoStudioCard
                  post={activePost}
                  selectedPlatforms={publishPlatforms}
                  onSelectedPlatformsChange={setPublishPlatforms}
                  onVideoPlanChange={handleVideoPlanChange}
                  onRenderStatusChange={setReelStatus}
                  onPublishVideoToPlatforms={handlePublishVideoToPlatforms}
                  onNotify={toast}
                />
              </div>

              {workspaceTab === "preview" ? (
                <div className="space-y-4">
                  <MobileFeedPreview
                    post={activePost}
                    pageHandle={
                      selectedVoice?.pageHandle ||
                      selectedVoice?.name ||
                      activeCollection?.handle ||
                      activeCollection?.name
                    }
                    highlightedKeyword={highlightedKeyword}
                  />

                  <DwellAnalyticsPanel
                    post={activePost}
                    activeKeyword={highlightedKeyword}
                    onSelectKeyword={setHighlightedKeyword}
                  />
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-2xl bg-[var(--bg-surface)]" />
      }
    >
      <StudioWorkspaceInner />
    </Suspense>
  );
}
