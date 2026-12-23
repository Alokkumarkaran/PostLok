"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Archive,
  BookmarkPlus,
  Camera,
  CheckCircle2,
  Eye,
  FileVideo,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useCollections } from "@frontend/components/collections/CollectionProvider";
import { useConfirmDelete } from "@frontend/components/layout/ConfirmDeleteProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import {
  WorkflowPipeline,
  type WorkflowNodeItem,
} from "@frontend/components/shared/WorkflowPipeline";
import { PublishOutcomesList } from "@frontend/components/shared/PublishOutcomesList";
import { MobileFeedPreview } from "@frontend/components/studio/MobileFeedPreview";
import { apiFetch } from "@frontend/lib/apiClient";
import {
  LANGUAGES,
  type ContentLanguage,
  type PublishTargetPlatform,
} from "@shared/constants";
import type { GeneratedPostDTO, PlatformPublishOutcome } from "@shared/types";

interface UploadAnalysisDetails {
  visualSummary: string;
  detectedHookMoment: string;
  emotionalTrigger: string;
  coverFrameTip: string;
  audioOrPacingTip: string;
  instagramAltText: string;
  whyItWorks: string;
}

const UPLOAD_TONES = [
  "Sharp & Conversational",
  "Warm Storyteller",
  "Bold Contrarian",
  "Educational & Crisp",
  "Motivational & Grounded",
] as const;

type EditorTab = "facebook" | "instagram" | "youtube" | "preview";

export default function UploadLabPage() {
  const { toast } = useToast();
  const { confirmDelete } = useConfirmDelete();
  const { activeCollection, refreshCollections, openEditModal } = useCollections();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string>("");
  const [dragActive, setDragActive] = useState(false);

  const [brief, setBrief] = useState("");
  const [language, setLanguage] = useState<ContentLanguage>(
    activeCollection?.defaultLanguage || "Hindi"
  );
  const [tone, setTone] = useState<string>(UPLOAD_TONES[0]);
  const [nicheKeywords, setNicheKeywords] = useState("");

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeStage, setAnalyzeStage] = useState("");
  const [uploadStep, setUploadStep] = useState<number>(-1); // -1 idle, 0..3 active, 4 done
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string>("");

  const [draftPost, setDraftPost] = useState<GeneratedPostDTO | null>(null);
  const [analysis, setAnalysis] = useState<UploadAnalysisDetails | null>(null);
  const [analysisMode, setAnalysisMode] = useState<"multimodal" | "brief-fallback">(
    "multimodal"
  );
  const [fallbackNote, setFallbackNote] = useState("");
  const [modelUsed, setModelUsed] = useState("");
  const [mediaType, setMediaType] = useState<"image" | "video" | null>(null);

  // Editable platform-specific fields
  const [hookLine, setHookLine] = useState("");
  const [postBody, setPostBody] = useState("");
  const [engagementCta, setEngagementCta] = useState("");
  const [fbHashtagsText, setFbHashtagsText] = useState("");
  const [igHashtagsText, setIgHashtagsText] = useState("");
  const [igAltText, setIgAltText] = useState("");
  const [ytTitle, setYtTitle] = useState("");
  const [ytDescription, setYtDescription] = useState("");
  const [ytTagsText, setYtTagsText] = useState("");

  const [editorTab, setEditorTab] = useState<EditorTab>("facebook");
  const [selectedPlatforms, setSelectedPlatforms] = useState<
    PublishTargetPlatform[]
  >(["facebook", "instagram"]);

  const [savingDraft, setSavingDraft] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishOutcomes, setPublishOutcomes] = useState<
    PlatformPublishOutcome[] | null
  >(null);

  useEffect(() => {
    if (activeCollection?.defaultLanguage && !draftPost) {
      setLanguage(activeCollection.defaultLanguage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCollection?._id]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  const isVideoFile =
    mediaType === "video" ||
    Boolean(selectedFile?.type?.startsWith("video/"));

  const applyFile = (file: File | null) => {
    if (!file) return;
    const isVid = file.type.startsWith("video/");
    const isImg = file.type.startsWith("image/");
    if (!isVid && !isImg) {
      toast({
        title: "Unsupported file type",
        description: "Upload an MP4/MOV/WebM video or JPG/PNG/WebP image.",
        kind: "error",
      });
      return;
    }
    if (file.size > 120 * 1024 * 1024) {
      toast({
        title: "File too large",
        description: "Maximum upload size is 120 MB.",
        kind: "error",
      });
      return;
    }

    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    const preview = URL.createObjectURL(file);
    setSelectedFile(file);
    setLocalPreviewUrl(preview);
    setMediaType(isVid ? "video" : "image");
    setDraftPost(null);
    setAnalysis(null);
    setPublishOutcomes(null);
    setSelectedPlatforms(
      isVid ? ["facebook", "instagram", "youtube"] : ["facebook", "instagram"]
    );
  };

  const resetLocalUploadState = () => {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setSelectedFile(null);
    setLocalPreviewUrl("");
    setMediaType(null);
    setDraftPost(null);
    setAnalysis(null);
    setPublishOutcomes(null);
    setUploadStep(-1);
    setUploadPct(0);
    setUploadError("");
    setAnalyzeStage("");
    setFallbackNote("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const performDeleteDraftFromDb = async (postId: string) => {
    const res = await apiFetch(`/api/vault/${postId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      toast({
        title: "Delete failed",
        description: errData.error || "Could not delete post from database.",
        kind: "error",
      });
      throw new Error(errData.error || "Delete failed");
    }
    void refreshCollections();
    resetLocalUploadState();
    toast({ title: "Post & media deleted from database", kind: "info" });
  };

  const clearFile = async () => {
    if (
      draftPost &&
      !draftPost._id.startsWith("temp-") &&
      draftPost.status !== "posted"
    ) {
      confirmDelete({
        title: "Remove Media & Delete Draft?",
        description:
          "Removing this uploaded file will also delete its saved draft and stored media from MongoDB.",
        itemLabel: hookLine || selectedFile?.name || "Uploaded draft",
        details: [
          "Deletes draft post record from MongoDB",
          "Deletes uploaded media file from server storage",
        ],
        confirmLabel: "Remove & Delete",
        onConfirm: async () => {
          await performDeleteDraftFromDb(draftPost._id);
        },
      });
      return;
    }
    resetLocalUploadState();
  };

  const handleDeleteFromDb = async () => {
    if (!draftPost) return;
    if (draftPost._id.startsWith("temp-")) {
      resetLocalUploadState();
      toast({ title: "Draft cleared", kind: "info" });
      return;
    }
    confirmDelete({
      title: "Delete Uploaded Post from Database?",
      description:
        "This permanently removes this post, all generated platform metadata, and the uploaded media file.",
      itemLabel: hookLine || selectedFile?.name || "Upload Lab post",
      details: [
        "Deletes post document from MongoDB",
        "Deletes uploaded image/video file from storage",
      ],
      confirmLabel: "Delete Permanently",
      onConfirm: async () => {
        await performDeleteDraftFromDb(draftPost._id);
      },
    });
  };

  const parseTags = (raw: string, withHash: boolean) =>
    raw
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (withHash ? (t.startsWith("#") ? t : `#${t}`) : t.replace(/^#+/, "")));

  const parseCommaTags = (raw: string) =>
    raw
      .split(",")
      .map((t) => t.trim().replace(/^#+/, ""))
      .filter(Boolean);

  const previewPost = useMemo<GeneratedPostDTO | null>(() => {
    if (!draftPost) return null;
    return {
      ...draftPost,
      hookLine,
      postBody,
      engagementCta,
      hashtags: parseTags(fbHashtagsText, true),
      instagramHashtags: parseTags(igHashtagsText, true),
      youtubeTitle: ytTitle,
      youtubeDescription: ytDescription,
      youtubeTags: parseCommaTags(ytTagsText),
      imageUrl: isVideoFile ? "" : draftPost.imageUrl || localPreviewUrl,
      videoUrl: isVideoFile ? draftPost.videoUrl || localPreviewUrl : "",
    };
  }, [
    draftPost,
    hookLine,
    postBody,
    engagementCta,
    fbHashtagsText,
    igHashtagsText,
    ytTitle,
    ytDescription,
    ytTagsText,
    isVideoFile,
    localPreviewUrl,
  ]);

  const handleAnalyze = async () => {
    if (!selectedFile) {
      toast({
        title: "Upload a video or image first",
        kind: "error",
      });
      return;
    }

    setAnalyzing(true);
    setPublishOutcomes(null);
    setFallbackNote("");
    setUploadError("");
    setUploadStep(0);
    setUploadPct(15);
    setAnalyzeStage("Uploading media securely to backend storage...");

    const jobId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let curStep = 0;
    let pollStopped = false;
    const pollTimer = setInterval(async () => {
      if (pollStopped) return;
      try {
        const pRes = await apiFetch(
          `/api/upload/analyze?jobId=${encodeURIComponent(jobId)}`
        );
        if (!pRes.ok || pollStopped) return;
        const pData = (await pRes.json()) as {
          found?: boolean;
          progress?: {
            step?: number;
            progressPct?: number;
            message?: string;
            warning?: string;
          };
        };
        if (pData.found && pData.progress && !pollStopped) {
          if (typeof pData.progress.step === "number") {
            curStep = Math.max(0, pData.progress.step);
            setUploadStep(curStep);
          }
          if (typeof pData.progress.progressPct === "number") {
            setUploadPct(pData.progress.progressPct);
          }
          if (pData.progress.message) {
            setAnalyzeStage(pData.progress.message);
          }
          if (pData.progress.warning) {
            setFallbackNote(pData.progress.warning);
          }
        }
      } catch {
        // Ignore transient poll errors while analyze request is running
      }
    }, 650);

    try {
      const form = new FormData();
      form.append("file", selectedFile);
      form.append("brief", brief.trim());
      form.append("language", language);
      form.append("tone", tone);
      form.append("nicheKeywords", nicheKeywords.trim());

      const res = await apiFetch(
        `/api/upload/analyze?jobId=${encodeURIComponent(jobId)}`,
        {
          method: "POST",
          body: form,
        }
      );
      const data = (await res.json()) as {
        post?: GeneratedPostDTO;
        mediaType?: "image" | "video";
        analysisMode?: "multimodal" | "brief-fallback";
        modelUsed?: string;
        fallbackNote?: string;
        analysis?: UploadAnalysisDetails;
        error?: string;
      };

      if (!res.ok || !data.post) {
        throw new Error(data.error || "Failed to analyze media.");
      }

      setUploadStep(4);
      setUploadPct(100);
      setAnalyzeStage(
        data.fallbackNote
          ? "Draft ready (with multimodal fallback notice)."
          : "All FB, IG & YouTube Shorts metadata ready for review!"
      );
      const p = data.post;
      setDraftPost(p);
      setMediaType(data.mediaType || (isVideoFile ? "video" : "image"));
      setAnalysis(data.analysis || null);
      setAnalysisMode(data.analysisMode || "multimodal");
      setFallbackNote(data.fallbackNote || "");
      setModelUsed(data.modelUsed || "");

      setHookLine(p.hookLine || "");
      setPostBody(p.postBody || "");
      setEngagementCta(p.engagementCta || "");
      setFbHashtagsText((p.hashtags || []).join(" "));
      setIgHashtagsText((p.instagramHashtags || []).join(" "));
      setIgAltText(data.analysis?.instagramAltText || p.imagePrompt || "");
      setYtTitle(p.youtubeTitle || "");
      setYtDescription(p.youtubeDescription || "");
      setYtTagsText((p.youtubeTags || []).join(", "));
      setEditorTab("facebook");

      void refreshCollections();

      toast({
        title: "Analysis complete — saved as Draft",
        description:
          "Review each platform tab, preview your post, and confirm manually when ready to publish.",
        kind: "success",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error";
      setUploadError(msg);
      setUploadStep(curStep);
      setAnalyzeStage(msg);
      toast({
        title: "Analysis failed",
        description: msg,
        kind: "error",
      });
    } finally {
      pollStopped = true;
      clearInterval(pollTimer);
      setAnalyzing(false);
    }
  };

  const buildPatchPayload = () => ({
    hookLine: hookLine.trim(),
    postBody: postBody.trim(),
    engagementCta: engagementCta.trim(),
    hashtags: parseTags(fbHashtagsText, true),
    instagramHashtags: parseTags(igHashtagsText, true),
    imagePrompt: igAltText.trim(),
    youtubeTitle: ytTitle.trim(),
    youtubeDescription: ytDescription.trim(),
    youtubeTags: parseCommaTags(ytTagsText),
  });

  const handleSaveDraft = async (): Promise<GeneratedPostDTO | null> => {
    if (!draftPost) return null;
    if (draftPost._id.startsWith("temp-")) {
      toast({
        title: "Database not configured",
        description: "Set MONGODB_URI to save drafts permanently.",
        kind: "error",
      });
      return draftPost;
    }

    setSavingDraft(true);
    try {
      const res = await apiFetch(`/api/vault/${draftPost._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPatchPayload()),
      });
      const data = (await res.json()) as { post?: GeneratedPostDTO; error?: string };
      if (!res.ok || !data.post) {
        throw new Error(data.error || "Could not save draft changes.");
      }
      setDraftPost(data.post);
      toast({
        title: "Draft saved cleanly",
        description: "Your edited FB, IG & YouTube Shorts fields are saved (not posted yet).",
        kind: "success",
      });
      return data.post;
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  const togglePlatform = (p: PublishTargetPlatform) => {
    if (p === "youtube" && !isVideoFile) {
      toast({
        title: "YouTube Shorts requires a video",
        description: "Upload an MP4/MOV/WebM video to publish to YouTube Shorts.",
        kind: "info",
      });
      return;
    }
    setSelectedPlatforms((prev) =>
      prev.includes(p) ? prev.filter((item) => item !== p) : [...prev, p]
    );
  };

  const handleOpenConfirm = async () => {
    if (!draftPost) return;
    if (selectedPlatforms.length === 0) {
      toast({
        title: "Select at least one platform",
        kind: "error",
      });
      return;
    }
    if (draftPost._id.startsWith("temp-")) {
      toast({
        title: "MongoDB required to publish",
        description: "Connect MongoDB Atlas in backend/.env so drafts can be published.",
        kind: "error",
      });
      return;
    }
    // Persist latest edits before showing confirmation summary
    const saved = await handleSaveDraft();
    if (saved) {
      setConfirmModalOpen(true);
    }
  };

  const handleConfirmedPublish = async () => {
    if (!draftPost) return;
    setPublishing(true);
    try {
      const res = await apiFetch(
        isVideoFile
          ? `/api/vault/${draftPost._id}/publish-video`
          : `/api/vault/${draftPost._id}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            platforms: selectedPlatforms,
            ...(isVideoFile && draftPost.videoUrl ? { videoUrl: draftPost.videoUrl } : {}),
          }),
        }
      );
      const data = (await res.json()) as {
        post?: GeneratedPostDTO;
        outcomes?: PlatformPublishOutcome[];
        error?: string;
      };
      if (data.post) setDraftPost(data.post);
      if (Array.isArray(data.outcomes)) setPublishOutcomes(data.outcomes);
      setConfirmModalOpen(false);
      void refreshCollections();

      if (!res.ok) {
        toast({
          title: "Publish failed",
          description: data.error || "Check platform credentials in Accounts.",
          kind: "error",
        });
        return;
      }

      const anyFailed = data.outcomes?.some((o) => !o.ok);
      toast({
        title: anyFailed
          ? "Published with partial warnings"
          : "Published to selected platforms!",
        description: data.outcomes
          ?.map((o) => `${o.platform.toUpperCase()}: ${o.ok ? "Posted" : o.error}`)
          .join(" · "),
        kind: anyFailed ? "info" : "success",
      });
    } catch (err) {
      toast({
        title: "Publish error",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setPublishing(false);
    }
  };

  const ytTagsCombinedLen = parseCommaTags(ytTagsText).join(",").length;
  const igTagCount = parseTags(igHashtagsText, true).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            <Upload className="h-5 w-5 text-indigo-400" />
            Manual Upload &amp; AI Optimizer
            <ActiveCollectionBadge />
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Upload your own video or image + a short brief. Gemini analyzes it for Facebook, Instagram &amp; YouTube Shorts, saves as draft, and{" "}
            <strong className="text-[var(--text-primary)]">only posts when you confirm.</strong>
          </p>
        </div>

        <Link
          href="/vault"
          className="flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold hover:border-indigo-500/40"
        >
          <Archive className="h-3.5 w-3.5 text-indigo-400" />
          Open Vault
        </Link>
      </div>

      {/* Interactive n8n Upload Analysis Flow */}
      {uploadStep >= 0 ? (
        <WorkflowPipeline
          title="Manual Media Packaging Workflow"
          badgeLabel={isVideoFile ? "Video + Shorts" : "Image + Feed"}
          progressPct={uploadPct}
          statusLabel={analyzeStage || "Packaging uploaded media..."}
          isRunning={analyzing}
          hasError={Boolean(uploadError)}
          errorMessage={uploadError || undefined}
          onRetry={() => void handleAnalyze()}
          onDismiss={() => {
            setUploadStep(-1);
            setUploadError("");
            setAnalyzeStage("");
          }}
          nodes={(
            [
              {
                id: "media",
                stepNumber: 1,
                title: "Media Ingest",
                subtitle: "Store video / image",
                ioLabel: "File → Local/CDN",
                edgeLabel: "Media Asset",
                icon: Upload,
              },
              {
                id: "vision",
                stepNumber: 2,
                title: "Gemini Multimodal",
                subtitle: "Hook & pacing scan",
                ioLabel: "Frames → Insights",
                edgeLabel: "Context JSON",
                icon: Eye,
              },
              {
                id: "seo",
                stepNumber: 3,
                title: "3-Channel SEO",
                subtitle: "FB, IG & YT metadata",
                ioLabel: "Insights → Copy",
                edgeLabel: "Copy + Tags",
                icon: Sparkles,
              },
              {
                id: "draft",
                stepNumber: 4,
                title: "Draft Ready",
                subtitle: "Manual review queue",
                ioLabel: "Copy → Vault Draft",
                edgeLabel: "Vault Draft",
                icon: CheckCircle2,
              },
            ] as const
          ).map((def, idx): WorkflowNodeItem => {
            const hasErr = Boolean(uploadError);
            const status = hasErr
              ? idx < uploadStep
                ? "completed"
                : idx === uploadStep
                  ? "error"
                  : "pending"
              : uploadStep >= 4
                ? idx === 1 && fallbackNote
                  ? "warning"
                  : "completed"
                : idx < uploadStep
                  ? "completed"
                  : idx === uploadStep
                    ? "running"
                    : "pending";
            const metric =
              status === "error"
                ? "Failed"
                : status === "warning"
                  ? "Fallback"
                  : status === "completed"
                    ? "Done"
                    : status === "running"
                      ? `${Math.max(10, Math.min(99, Math.round(uploadPct)))}%`
                      : undefined;
            return {
              ...def,
              metric,
              status,
              detail: status === "running" ? analyzeStage : def.subtitle,
              error: status === "error" ? uploadError : undefined,
              warning: status === "warning" ? fallbackNote : undefined,
            };
          })}
        />
      ) : null}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Upload + Brief + AI Insights */}
        <div className="min-w-0 space-y-4 lg:col-span-5 2xl:col-span-4">
          {/* Dropzone Card */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">
                1. Upload Video or Image
              </h2>
              {selectedFile ? (
                <button
                  type="button"
                  onClick={() => void clearFile()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 hover:underline"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              ) : null}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => applyFile(e.target.files?.[0] || null)}
            />

            {!selectedFile ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  applyFile(e.dataTransfer.files?.[0] || null);
                }}
                className={`flex min-h-[200px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
                  dragActive
                    ? "border-indigo-500 bg-indigo-500/10"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 hover:border-indigo-500/50 hover:bg-indigo-500/5"
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
                  <Upload className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                  Drop your Video or Image here
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  or click to browse · MP4, MOV, WebM, JPG, PNG, WebP (max 120 MB)
                </p>
                <div className="mt-3 flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2.5 py-1 ring-1 ring-[var(--border-subtle)]">
                    <FileVideo className="h-3 w-3 text-rose-400" /> Reels / Shorts
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2.5 py-1 ring-1 ring-[var(--border-subtle)]">
                    <ImageIcon className="h-3 w-3 text-sky-400" /> Feed Photos
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-black">
                  {isVideoFile ? (
                    <video
                      src={localPreviewUrl}
                      controls
                      playsInline
                      className="max-h-[300px] w-full object-contain"
                    />
                  ) : (
                    <img
                      src={localPreviewUrl}
                      alt="Uploaded preview"
                      className="max-h-[300px] w-full object-contain"
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)]/55 px-3 py-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    {isVideoFile ? (
                      <FileVideo className="h-4 w-4 shrink-0 text-rose-400" />
                    ) : (
                      <ImageIcon className="h-4 w-4 shrink-0 text-sky-400" />
                    )}
                    <span className="truncate font-medium">
                      {selectedFile.name}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                    {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
                  </span>
                </div>
              </div>
            )}

            {/* Brief & Controls */}
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  2. Brief About This {isVideoFile ? "Video" : "Media"}
                </label>
                <textarea
                  rows={4}
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  placeholder="Describe what's happening, the core lesson/story, target audience, or any specific call-to-action you want Gemini to weave in..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Output Language
                  </label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as ContentLanguage)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm outline-none"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Tone / Style
                  </label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm outline-none"
                  >
                    {UPLOAD_TONES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Target Keywords (optional, comma-separated)
                </label>
                <input
                  value={nicheKeywords}
                  onChange={(e) => setNicheKeywords(e.target.value)}
                  placeholder="e.g. fitness tips, fat loss, workout india"
                  className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleAnalyze()}
                disabled={!selectedFile || analyzing}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 disabled:opacity-50"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing with Gemini...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Analyze &amp; Generate All Platform Copy
                  </>
                )}
              </button>

              {analyzing && analyzeStage ? (
                <p className="text-center text-xs font-medium text-indigo-400">
                  {analyzeStage}
                </p>
              ) : null}
            </div>
          </div>

          {/* AI Analysis Insights Card */}
          {analysis ? (
            <div className="space-y-3 rounded-2xl border border-indigo-500/25 bg-[var(--bg-surface)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 font-display text-sm font-bold">
                  <Lightbulb className="h-4 w-4 text-amber-400" />
                  Gemini Media Intelligence
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    analysisMode === "multimodal"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-amber-500/15 text-amber-400"
                  }`}
                >
                  {analysisMode === "multimodal" ? "Multimodal Vision" : "Brief Mode"}
                </span>
              </div>

              {fallbackNote ? (
                <p className="rounded-xl bg-amber-500/10 p-2.5 text-[11px] text-amber-400">
                  {fallbackNote}
                </p>
              ) : null}

              {draftPost ? (
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-subtle)]/50 p-2.5 text-center">
                  <div>
                    <p className="font-display text-base font-bold text-indigo-400">
                      {draftPost.analytics?.hookScore ?? 85}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">Hook Score</p>
                  </div>
                  <div>
                    <p className="font-display text-base font-bold text-emerald-400">
                      {draftPost.analytics?.humanFeelScore ?? 92}%
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">Human Feel</p>
                  </div>
                  <div>
                    <p className="font-display text-base font-bold text-sky-400">
                      {draftPost.analytics?.estimatedDwellSeconds ?? 25}s
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">Est. Dwell</p>
                  </div>
                </div>
              ) : null}

              <div className="space-y-2 text-xs leading-relaxed">
                <p>
                  <strong className="text-[var(--text-primary)]">What AI Saw: </strong>
                  <span className="text-[var(--text-secondary)]">
                    {analysis.visualSummary}
                  </span>
                </p>
                <p>
                  <strong className="text-[var(--text-primary)]">Hook Moment: </strong>
                  <span className="text-[var(--text-secondary)]">
                    {analysis.detectedHookMoment}
                  </span>
                </p>
                <p>
                  <strong className="text-[var(--text-primary)]">Cover / Overlay Tip: </strong>
                  <span className="text-[var(--text-secondary)]">
                    {analysis.coverFrameTip}
                  </span>
                </p>
                <p>
                  <strong className="text-[var(--text-primary)]">Pacing / Audio Tip: </strong>
                  <span className="text-[var(--text-secondary)]">
                    {analysis.audioOrPacingTip}
                  </span>
                </p>
                <p>
                  <strong className="text-[var(--text-primary)]">Why It Works: </strong>
                  <span className="text-[var(--text-secondary)]">
                    {analysis.whyItWorks}
                  </span>
                </p>
                {modelUsed ? (
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Model: {modelUsed} · Saved as Draft (not auto-posted)
                  </p>
                ) : null}
              </div>

              {draftPost?.alternateHooks?.length ? (
                <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
                  <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                    Click to swap Hook Line:
                  </p>
                  <div className="space-y-1.5">
                    {draftPost.alternateHooks.map((alt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setHookLine(alt);
                          toast({ title: "Hook swapped!", kind: "info" });
                        }}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-left text-xs text-[var(--text-secondary)] transition hover:border-indigo-500/40 hover:text-[var(--text-primary)]"
                      >
                        {alt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Right: Editable All-Platform Package + Preview + Confirm Gate */}
        <div className="min-w-0 space-y-4 lg:col-span-7 2xl:col-span-8">
          {!draftPost ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 p-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/12 text-indigo-400">
                <Sparkles className="h-7 w-7" />
              </div>
              <h2 className="mt-4 font-display text-base font-bold">
                Your Multi-Platform Package Will Appear Here
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
                Upload a video or image on the left, add a brief, and click{" "}
                <strong>Analyze &amp; Generate All Platform Copy</strong>. Gemini will populate editable, algorithm-ready fields for Facebook, Instagram, and YouTube Shorts plus a live mobile preview — and nothing posts until you explicitly confirm.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Editor & Preview Card */}
              <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                {/* Tab Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-4 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: "facebook", label: "Facebook", icon: Share2 },
                        { id: "instagram", label: "Instagram", icon: Camera },
                        { id: "youtube", label: "YouTube Shorts", icon: Video },
                        { id: "preview", label: "Live Preview", icon: Eye },
                      ] as const
                    ).map((t) => {
                      const Icon = t.icon;
                      const active = editorTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setEditorTab(t.id)}
                          className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                            active
                              ? "bg-[var(--bg-surface)] text-indigo-400 shadow-sm ring-1 ring-indigo-500/30"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {t.label}
                        </button>
                      );
                    })}
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      draftPost.status === "posted"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-amber-500/15 text-amber-400"
                    }`}
                  >
                    {draftPost.status === "posted" ? "Published" : "Draft — Not Posted"}
                  </span>
                </div>

                {/* Tab Body */}
                <div className="p-4 sm:p-5">
                  {editorTab === "facebook" ? (
                    <div className="space-y-3.5">
                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <label className="font-medium text-[var(--text-secondary)]">
                            Facebook Hook Line (above &ldquo;See more&rdquo;)
                          </label>
                          <span
                            className={`text-[11px] font-semibold ${
                              hookLine.length <= 125
                                ? "text-emerald-400"
                                : "text-amber-400"
                            }`}
                          >
                            {hookLine.length} / 125 chars
                          </span>
                        </div>
                        <input
                          value={hookLine}
                          onChange={(e) => setHookLine(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm font-medium outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                          Post Body (shared caption base for FB &amp; IG)
                        </label>
                        <textarea
                          rows={6}
                          value={postBody}
                          onChange={(e) => setPostBody(e.target.value)}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-sm leading-relaxed outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                          Engagement CTA (comment / share prompt)
                        </label>
                        <input
                          value={engagementCta}
                          onChange={(e) => setEngagementCta(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                          Facebook Hashtags (3–5 recommended)
                        </label>
                        <input
                          value={fbHashtagsText}
                          onChange={(e) => setFbHashtagsText(e.target.value)}
                          placeholder="#tag1 #tag2 #tag3"
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  ) : null}

                  {editorTab === "instagram" ? (
                    <div className="space-y-3.5">
                      <p className="rounded-xl border border-pink-500/20 bg-pink-500/5 p-3 text-xs text-[var(--text-secondary)]">
                        Instagram uses your Hook + Body + CTA above followed by these dedicated reach hashtags.
                      </p>

                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <label className="font-medium text-[var(--text-secondary)]">
                            Instagram Hashtags (space-separated)
                          </label>
                          <span
                            className={`text-[11px] font-semibold ${
                              igTagCount <= 30 ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {igTagCount} / 30 tags
                          </span>
                        </div>
                        <textarea
                          rows={4}
                          value={igHashtagsText}
                          onChange={(e) => setIgHashtagsText(e.target.value)}
                          placeholder="#reels #trending ..."
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                          Instagram SEO Alt Text
                        </label>
                        <input
                          value={igAltText}
                          onChange={(e) => setIgAltText(e.target.value)}
                          placeholder="Concise description for accessibility & Instagram search"
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  ) : null}

                  {editorTab === "youtube" ? (
                    <div className="space-y-3.5">
                      {!isVideoFile ? (
                        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            You uploaded an image. YouTube Shorts metadata is ready below to copy, or upload an MP4/MOV/WebM video to publish directly to YouTube Shorts.
                          </span>
                        </div>
                      ) : null}

                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <label className="font-medium text-[var(--text-secondary)]">
                            YouTube Shorts Title
                          </label>
                          <span
                            className={`text-[11px] font-semibold ${
                              ytTitle.length <= 100
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }`}
                          >
                            {ytTitle.length} / 100 chars
                          </span>
                        </div>
                        <input
                          value={ytTitle}
                          onChange={(e) => setYtTitle(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm font-medium outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <label className="font-medium text-[var(--text-secondary)]">
                            YouTube Description (SEO Hook + CTA + Hashtags)
                          </label>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {ytDescription.length} / 5000
                          </span>
                        </div>
                        <textarea
                          rows={6}
                          value={ytDescription}
                          onChange={(e) => setYtDescription(e.target.value)}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-3 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <label className="font-medium text-[var(--text-secondary)]">
                            YouTube Search Tags (comma-separated, no #)
                          </label>
                          <span
                            className={`text-[11px] font-semibold ${
                              ytTagsCombinedLen <= 500
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }`}
                          >
                            {ytTagsCombinedLen} / 500 chars
                          </span>
                        </div>
                        <input
                          value={ytTagsText}
                          onChange={(e) => setYtTagsText(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  ) : null}

                  {editorTab === "preview" && previewPost ? (
                    <MobileFeedPreview
                      post={previewPost}
                      pageHandle={
                        activeCollection?.handle || activeCollection?.name
                      }
                      highlightedKeyword={null}
                    />
                  ) : null}
                </div>
              </div>

              {/* Publish Gate Bar (NEVER automatic!) */}
              <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-1.5 font-display text-sm font-bold">
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      3. Choose Platforms &amp; Confirm Publish
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      Target collection:{" "}
                      <strong className="text-[var(--text-primary)]">
                        {activeCollection?.name || "Main Account"}
                      </strong>{" "}
                      — nothing posts until you confirm in the next step.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditorTab("preview")}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-400 hover:underline"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview First
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: "facebook" as const,
                        label: "Facebook Page",
                        connected: Boolean(
                          activeCollection?.platforms.facebook.configured
                        ),
                        disabled: false,
                      },
                      {
                        id: "instagram" as const,
                        label: isVideoFile ? "Instagram Reels" : "Instagram Feed",
                        connected: Boolean(
                          activeCollection?.platforms.instagram.configured
                        ),
                        disabled: false,
                      },
                      {
                        id: "youtube" as const,
                        label: "YouTube Shorts",
                        connected: Boolean(
                          activeCollection?.platforms.youtube.configured
                        ),
                        disabled: !isVideoFile,
                      },
                    ]
                  ).map((item) => {
                    const checked = selectedPlatforms.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => togglePlatform(item.id)}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                          item.disabled
                            ? "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 opacity-50"
                            : checked
                              ? "border-indigo-500/50 bg-indigo-500/12"
                              : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 hover:border-indigo-500/35"
                        }`}
                      >
                        <div>
                          <p className="font-semibold text-[var(--text-primary)]">
                            {item.label}
                          </p>
                          <p
                            className={`text-[10px] ${
                              item.disabled
                                ? "text-[var(--text-muted)]"
                                : item.connected
                                  ? "text-emerald-400"
                                  : "text-amber-400"
                            }`}
                          >
                            {item.disabled
                              ? "Video required"
                              : item.connected
                                ? "Connected"
                                : "Not connected"}
                          </p>
                        </div>
                        <CheckCircle2
                          className={`h-4 w-4 shrink-0 ${
                            checked && !item.disabled
                              ? "text-indigo-400"
                              : "text-[var(--text-muted)] opacity-35"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleDeleteFromDb()}
                    disabled={savingDraft || publishing}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete from DB
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSaveDraft()}
                    disabled={savingDraft}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-4 text-xs font-semibold hover:border-indigo-500/40 disabled:opacity-50"
                  >
                    {savingDraft ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <BookmarkPlus className="h-3.5 w-3.5 text-indigo-400" />
                    )}
                    Save Draft Only
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleOpenConfirm()}
                    disabled={selectedPlatforms.length === 0 || savingDraft}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Review &amp; Confirm Publish ({selectedPlatforms.length})
                  </button>
                </div>

                {publishOutcomes?.length ||
                (draftPost?.publishResults &&
                  Object.keys(draftPost.publishResults).length > 0) ? (
                  <div className="border-t border-[var(--border-subtle)] pt-3">
                    <PublishOutcomesList
                      publishResults={draftPost?.publishResults}
                      outcomes={publishOutcomes}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal — Guarantees ZERO Accidental/Automatic Posting */}
      <AnimatePresence>
        {confirmModalOpen && draftPost ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !publishing && setConfirmModalOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                    Confirm Manual Publish
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Double-check your target account and platforms before posting live.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => setConfirmModalOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3 py-2.5">
                  <span className="text-[var(--text-muted)]">Target Collection</span>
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

                <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3 py-2.5">
                  <span className="text-[var(--text-muted)]">Media Type</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {isVideoFile ? "Uploaded Video" : "Uploaded Image"}
                  </span>
                </div>

                <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Publishing To ({selectedPlatforms.length})
                  </p>
                  {selectedPlatforms.map((plat) => {
                    const ok =
                      plat === "facebook"
                        ? activeCollection?.platforms.facebook.configured
                        : plat === "instagram"
                          ? activeCollection?.platforms.instagram.configured
                          : activeCollection?.platforms.youtube.configured;
                    return (
                      <div key={plat} className="flex items-center justify-between">
                        <span className="font-semibold capitalize">{plat}</span>
                        {ok ? (
                          <span className="text-emerald-400">Ready</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmModalOpen(false);
                              if (activeCollection) openEditModal(activeCollection);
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

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3">
                  <p className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                    Hook Preview
                  </p>
                  <p className="mt-1 line-clamp-2 font-medium text-[var(--text-primary)]">
                    {hookLine}
                  </p>
                  {selectedPlatforms.includes("youtube") && ytTitle ? (
                    <p className="mt-1.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                      YT: {ytTitle}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => setConfirmModalOpen(false)}
                  className="min-h-[42px] rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                >
                  Cancel — Keep as Draft
                </button>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => void handleConfirmedPublish()}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {publishing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Publishing...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      Yes, Publish Now
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
