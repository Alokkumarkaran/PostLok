"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Film,
  Images,
  Loader2,
  Mic,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import {
  AUDIO_MOOD_OPTIONS,
  CAPTION_ACCENT_PRESETS,
  CAPTION_STYLES,
  VIDEO_MOTION_STYLES,
  type CaptionStyle,
  type PublishTargetPlatform,
  type VideoMotionStyle,
} from "@shared/constants";
import { PlatformPublishSelector } from "@frontend/components/shared/PlatformPublishSelector";
import { PublishOutcomesList } from "@frontend/components/shared/PublishOutcomesList";
import {
  readAudioFileAsDataUrl,
  startMicRecording,
  type MicRecorderHandle,
} from "@frontend/lib/browserAudio";
import type { GeneratedPostDTO, VideoSceneDTO } from "@shared/types";
import { apiFetch, mediaUrl } from "@frontend/lib/apiClient";

export interface ReelRenderStatus {
  stage: "idle" | "scenes" | "audio" | "rendering" | "done" | "error";
  progress: number;
  message: string;
}

interface VideoStudioCardProps {
  post: GeneratedPostDTO;
  selectedPlatforms?: PublishTargetPlatform[];
  onSelectedPlatformsChange?: (platforms: PublishTargetPlatform[]) => void;
  onVideoPlanChange?: (patch: Partial<GeneratedPostDTO>) => void;
  onRenderStatusChange?: (status: ReelRenderStatus) => void;
  onPublishVideoToPlatforms?: (
    videoUrl: string,
    platforms: PublishTargetPlatform[]
  ) => Promise<void>;
  onNotify?: (opts: {
    title: string;
    description?: string;
    kind?: "success" | "error" | "info";
  }) => void;
}

function buildFallbackScenes(post: GeneratedPostDTO): VideoSceneDTO[] {
  if (post.videoScenes && post.videoScenes.length > 0) {
    return post.videoScenes;
  }
  const captions = post.videoCaptions?.length
    ? post.videoCaptions
    : [
        post.videoHookOverlay || post.hookLine.slice(0, 52),
        "Most creators miss this exact turning point",
        post.engagementCta.slice(0, 52),
      ];
  return captions.map((caption, idx) => ({
    sceneNumber: idx + 1,
    imagePrompt: post.imagePrompt || "",
    motionCue: post.videoMotionStyle || "Ken Burns Cinematic Zoom",
    caption,
    highlightWord: caption.split(/\s+/)[1] || "",
    voiceoverLine: caption,
    imageUrl: post.imageUrl || "",
    durationSec: 3,
  }));
}

export function VideoStudioCard({
  post,
  selectedPlatforms,
  onSelectedPlatformsChange,
  onVideoPlanChange,
  onRenderStatusChange,
  onPublishVideoToPlatforms,
  onNotify,
}: VideoStudioCardProps) {
  const [localPlatforms, setLocalPlatforms] = useState<PublishTargetPlatform[]>([
    "facebook",
    "instagram",
    "youtube",
  ]);
  const activePlatforms = selectedPlatforms || localPlatforms;
  const updatePlatforms = onSelectedPlatformsChange || setLocalPlatforms;
  const [motionStyle, setMotionStyle] = useState<VideoMotionStyle>(
    post.videoMotionStyle || "Ken Burns Cinematic Zoom"
  );
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>("typing");
  const [hookOverlay, setHookOverlay] = useState<string>(
    post.videoHookOverlay || post.hookLine.slice(0, 55)
  );
  const [scenes, setScenes] = useState<VideoSceneDTO[]>(() =>
    buildFallbackScenes(post)
  );
  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0);
  const [videoPrompt, setVideoPrompt] = useState<string>(post.videoPrompt || "");
  const [accentColor, setAccentColor] = useState<string>(
    post.videoAccentColor || "#fbbf24"
  );
  const [audioMood, setAudioMood] = useState<string>(
    post.audioMood || "Warm Storytelling"
  );
  const [renderedVideoUrl, setRenderedVideoUrl] = useState<string>(
    post.videoUrl || ""
  );
  const [isPreviewMuted, setIsPreviewMuted] = useState(true);
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [customVoiceoverDataUrl, setCustomVoiceoverDataUrl] = useState<string>("");
  const [customVoiceoverName, setCustomVoiceoverName] = useState<string>("");
  const [voiceStatus, setVoiceStatus] = useState<{
    localTtsConfigured: boolean;
    hasSavedVoiceSample: boolean;
  } | null>(null);
  const [voiceWarningMsg, setVoiceWarningMsg] = useState<string>("");
  const [copiedVoiceScript, setCopiedVoiceScript] = useState(false);
  const recorderHandleRef = useRef<MicRecorderHandle | null>(null);

  const [isGeneratingScenes, setIsGeneratingScenes] = useState(false);
  const [isRefreshingPlan, setIsRefreshingPlan] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [renderError, setRenderError] = useState<string>("");
  const [isPublishingVideo, setIsPublishingVideo] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const videoPlayerRef = useRef<HTMLVideoElement | null>(null);
  const lastPostIdRef = useRef<string>("");

  useEffect(() => {
    const isDifferentPost = lastPostIdRef.current !== post._id;
    lastPostIdRef.current = post._id;

    setMotionStyle(post.videoMotionStyle || "Ken Burns Cinematic Zoom");
    setHookOverlay(post.videoHookOverlay || post.hookLine.slice(0, 55));
    setScenes(buildFallbackScenes(post));
    setVideoPrompt(post.videoPrompt || "");
    setAccentColor(post.videoAccentColor || "#fbbf24");
    setAudioMood(post.audioMood || "Warm Storytelling");
    if (post.videoUrl) {
      setRenderedVideoUrl(post.videoUrl);
    } else if (isDifferentPost) {
      setRenderedVideoUrl("");
    }

    if (isDifferentPost) {
      setSelectedSceneIdx(0);
      setRenderError("");
      setCustomVoiceoverDataUrl("");
      setCustomVoiceoverName("");
      setVoiceWarningMsg("");
    }
  }, [post]);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/studio/voice-status")
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && typeof d?.localTtsConfigured === "boolean") {
          setVoiceStatus({
            localTtsConfigured: d.localTtsConfigured,
            hasSavedVoiceSample: Boolean(d.hasSavedVoiceSample),
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [post._id]);

  const handleUploadCustomVoice = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await readAudioFileAsDataUrl(file, 8 * 1024 * 1024);
      setCustomVoiceoverDataUrl(dataUrl);
      setCustomVoiceoverName(file.name);
      setVoiceWarningMsg("");
      onNotify?.({
        title: `Audio uploaded: ${file.name}`,
        description: "Click 'Render 9:16 MP4 Reel' to use YOUR real voice.",
        kind: "success",
      });
    } catch (err) {
      onNotify?.({
        title: "Invalid audio file",
        description: err instanceof Error ? err.message : "Could not read file.",
        kind: "error",
      });
    }
  };

  const handleToggleMicRecording = async () => {
    if (isRecordingMic) {
      recorderHandleRef.current?.stop();
      setIsRecordingMic(false);
      return;
    }

    const handle = await startMicRecording({
      onComplete: (dataUrl) => {
        setIsRecordingMic(false);
        setCustomVoiceoverDataUrl(dataUrl);
        setCustomVoiceoverName("Recorded Mic Voiceover");
        setVoiceWarningMsg("");
        onNotify?.({
          title: "Your voice recording is ready!",
          description: "Click Render 9:16 MP4 Reel to mix your real voice.",
          kind: "success",
        });
      },
      onError: (msg) => {
        setIsRecordingMic(false);
        onNotify?.({
          title: "Microphone permission denied",
          description: msg,
          kind: "error",
        });
      },
    });
    if (handle) {
      recorderHandleRef.current = handle;
      setIsRecordingMic(true);
    }
  };

  const readySceneImages = useMemo(
    () => scenes.filter((s) => Boolean(s.imageUrl)),
    [scenes]
  );

  const combinedSpokenScript = useMemo(
    () =>
      scenes
        .map((s) => (s.voiceoverLine || s.caption || "").trim())
        .filter(Boolean)
        .join(" "),
    [scenes]
  );

  const hasRenderableAssets = readySceneImages.length > 0 || Boolean(post.imageUrl);

  const handleRenderFfmpegMp4 = async () => {
    if (!hasRenderableAssets) {
      onNotify?.({
        title: "Generate scenes first",
        description:
          "Click 'Make 5 Cloudflare Scenes (9:16)' to create scene visuals first.",
        kind: "info",
      });
      return;
    }

    setIsRendering(true);
    setRenderError("");
    onRenderStatusChange?.({
      stage: "rendering",
      progress: 82,
      message: "Rendering 9:16 MP4 with FFmpeg (voiceover + captions + xfade)...",
    });

    try {
      const res = await apiFetch("/api/studio/video-render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post._id,
          scenes,
          fallbackImageUrl: post.imageUrl,
          language: post.language,
          hookOverlay,
          motionStyle,
          captionStyle,
          accentColor,
          videoPrompt,
          audioMood,
          ...(customVoiceoverDataUrl ? { customVoiceoverDataUrl } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "FFmpeg MP4 rendering failed");
      }

      const nextScenes =
        Array.isArray(data.updatedScenes) && data.updatedScenes.length > 0
          ? data.updatedScenes
          : scenes;
      setRenderedVideoUrl(data.videoUrl);
      setScenes(nextScenes);
      setVoiceWarningMsg(data.voiceWarning || "");
      onVideoPlanChange?.({
        videoUrl: data.videoUrl,
        videoDurationSec: data.durationSec,
        videoMotionStyle: motionStyle,
        videoAccentColor: accentColor,
        videoHookOverlay: hookOverlay,
        videoPrompt,
        videoScenes: nextScenes,
      });
      onRenderStatusChange?.({
        stage: "done",
        progress: 100,
        message: `FFmpeg MP4 Ready (${data.durationSec}s · ${data.sceneCount} scenes · ${data.voiceoverCount} audio clips)`,
      });
      onNotify?.({
        title: data.voiceWarning
          ? "MP4 Ready (Used Fallback AI Voice)"
          : data.aiClipUrl
            ? `MP4 Ready + AI Motion Scene ${(data.aiClipSceneIndex ?? 1) + 1}!`
            : "FFmpeg 9:16 MP4 Reel Ready!",
        description:
          data.voiceWarning ||
          data.aiClipNote ||
          `${data.durationSec}s H.264 MP4 rendered with ${data.sceneCount} scenes & ${data.voiceoverCount} synced voiceovers.`,
        kind: data.voiceWarning ? "info" : "success",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "FFmpeg MP4 failed";
      setRenderError(msg);
      onRenderStatusChange?.({
        stage: "error",
        progress: 0,
        message: msg,
      });
      onNotify?.({
        title: "FFmpeg render failed",
        description: msg,
        kind: "error",
      });
    } finally {
      setIsRendering(false);
    }
  };

  const handleGenerateFiveCloudflareScenes = async (regeneratePlan = true) => {
    setIsGeneratingScenes(true);
    setRenderError("");
    onRenderStatusChange?.({
      stage: "scenes",
      progress: 50,
      message:
        "Generating 5 distinct Cloudflare 9:16 images & rendering FFmpeg MP4...",
    });

    try {
      const res = await apiFetch("/api/studio/video-scenes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post._id,
          brandVoiceId: post.brandVoiceId || undefined,
          hookLine: post.hookLine,
          postBody: post.postBody,
          engagementCta: post.engagementCta,
          imagePrompt: post.imagePrompt,
          language: post.language,
          imageStyle: post.imageStyle,
          preferredMotionStyle: motionStyle,
          existingScenes: regeneratePlan ? undefined : scenes,
          regeneratePlan,
          ...(customVoiceoverDataUrl ? { customVoiceoverDataUrl } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate 5 scenes + MP4");
      }

      const plan = data.videoPlan;
      setScenes(plan.videoScenes || []);
      if (plan.videoPrompt) setVideoPrompt(plan.videoPrompt);
      if (plan.videoMotionStyle) setMotionStyle(plan.videoMotionStyle);
      if (plan.videoHookOverlay) setHookOverlay(plan.videoHookOverlay);
      if (plan.videoAccentColor) setAccentColor(plan.videoAccentColor);
      if (data.videoUrl) setRenderedVideoUrl(data.videoUrl);
      setVoiceWarningMsg(data.voiceWarning || "");

      onVideoPlanChange?.({
        aspectRatio: "9:16",
        imageUrl: data.imageUrl || post.imageUrl,
        videoUrl: data.videoUrl || post.videoUrl,
        videoPrompt: plan.videoPrompt || post.videoPrompt,
        videoMotionStyle: plan.videoMotionStyle || post.videoMotionStyle,
        videoHookOverlay: plan.videoHookOverlay || post.videoHookOverlay,
        videoCaptions: plan.videoCaptions || post.videoCaptions,
        videoAccentColor: plan.videoAccentColor || post.videoAccentColor,
        videoDurationSec: plan.videoDurationSec || 15,
        narrationScript: plan.narrationScript || post.narrationScript,
        audioMood: plan.audioMood || post.audioMood,
        videoScenes: plan.videoScenes,
      });

      onRenderStatusChange?.({
        stage: "done",
        progress: 100,
        message: "5 Cloudflare 9:16 Scenes & FFmpeg MP4 Reel ready!",
      });
      onNotify?.({
        title: data.voiceWarning
          ? "5 Scenes + MP4 Ready (Used Fallback AI Voice)"
          : "5 Distinct Scenes + FFmpeg MP4 Ready!",
        description:
          data.voiceWarning ||
          "9:16 H.264 MP4 rendered with synced audio & captions.",
        kind: data.voiceWarning ? "info" : "success",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Scene generation failed";
      setRenderError(msg);
      onRenderStatusChange?.({
        stage: "error",
        progress: 0,
        message: msg,
      });
      onNotify?.({
        title: "Could not build 5 scenes & MP4",
        description: msg,
        kind: "error",
      });
    } finally {
      setIsGeneratingScenes(false);
    }
  };

  const handleRefreshAiMotionPlan = async () => {
    setIsRefreshingPlan(true);
    try {
      const res = await apiFetch("/api/studio/video-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post._id,
          hookLine: post.hookLine,
          postBody: post.postBody,
          engagementCta: post.engagementCta,
          imagePrompt: post.imagePrompt,
          language: post.language,
          preferredMotionStyle: motionStyle,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update storyboard");

      const plan = data.videoPlan;
      const mergedScenes: VideoSceneDTO[] = (plan.videoScenes || []).map(
        (sc: VideoSceneDTO, idx: number) => ({
          ...sc,
          imageUrl: scenes[idx]?.imageUrl || post.imageUrl || "",
        })
      );

      setVideoPrompt(plan.videoPrompt);
      setMotionStyle(plan.videoMotionStyle);
      setHookOverlay(plan.videoHookOverlay);
      setAccentColor(plan.videoAccentColor);
      setScenes(mergedScenes);

      onVideoPlanChange?.({
        videoPrompt: plan.videoPrompt,
        videoMotionStyle: plan.videoMotionStyle,
        videoHookOverlay: plan.videoHookOverlay,
        videoCaptions: plan.videoCaptions,
        videoAccentColor: plan.videoAccentColor,
        narrationScript: plan.narrationScript,
        audioMood: plan.audioMood,
        videoScenes: mergedScenes,
      });

      onNotify?.({
        title: "Captions, Audio Script & Prompts Synced",
        kind: "success",
      });
    } catch (err) {
      onNotify?.({
        title: "Storyboard sync error",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setIsRefreshingPlan(false);
    }
  };

  const handleUpdateScene = (idx: number, patch: Partial<VideoSceneDTO>) => {
    setScenes((prev) => {
      const next = prev.map((sc, i) => (i === idx ? { ...sc, ...patch } : sc));
      onVideoPlanChange?.({
        videoScenes: next,
        videoCaptions: next.map((s) => s.caption),
      });
      return next;
    });
  };

  const handleTogglePreviewSound = () => {
    const nextMuted = !isPreviewMuted;
    setIsPreviewMuted(nextMuted);
    if (videoPlayerRef.current) {
      videoPlayerRef.current.muted = nextMuted;
      if (!nextMuted) {
        void videoPlayerRef.current.play().catch(() => {});
      }
    }
  };

  const handleCopyVideoPrompt = async () => {
    if (!videoPrompt) return;
    await navigator.clipboard.writeText(videoPrompt);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
    onNotify?.({ title: "Copied Reel direction prompt", kind: "success" });
  };

  const handlePublishVideo = async () => {
    if (!renderedVideoUrl || !onPublishVideoToPlatforms) return;
    setIsPublishingVideo(true);
    try {
      await onPublishVideoToPlatforms(renderedVideoUrl, activePlatforms);
    } finally {
      setIsPublishingVideo(false);
    }
  };

  const activeScene = scenes[selectedSceneIdx] || scenes[0];
  const uniqueImagesCount = new Set(
    scenes.map((s) => s.imageUrl).filter(Boolean)
  ).size;

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-teal-400">
            <Film className="h-3.5 w-3.5" />
            FFmpeg 9:16 Multi-Scene MP4 Reel Studio
          </span>
          <p className="text-xs text-[var(--text-muted)]">
            {uniqueImagesCount >= 4
              ? `${uniqueImagesCount} distinct Cloudflare 9:16 images · Synced ${post.language} audio + H.264 MP4`
              : "Generates 5 distinct Cloudflare images + synced audio into one FFmpeg 9:16 MP4"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isRefreshingPlan || isGeneratingScenes}
            onClick={handleRefreshAiMotionPlan}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-primary)] transition hover:border-teal-500/40 disabled:opacity-50"
          >
            {isRefreshingPlan ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-teal-400" />
            )}
            AI Sync Script
          </button>

          <button
            type="button"
            disabled={isGeneratingScenes || isRendering}
            onClick={() => handleGenerateFiveCloudflareScenes(true)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3 text-xs font-semibold text-amber-500 transition hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
          >
            {isGeneratingScenes ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Images className="h-3.5 w-3.5" />
            )}
            {uniqueImagesCount >= 4
              ? "Regenerate 5 Scenes + MP4"
              : "Make 5 Scenes + FFmpeg MP4"}
          </button>
        </div>
      </div>

      {/* Live Rendering Loader OR Server-Rendered MP4 Player */}
      {isGeneratingScenes || isRendering ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-teal-500/30 bg-teal-500/5 p-6 text-center">
          <Loader2 className="mb-2.5 h-7 w-7 animate-spin text-teal-400" />
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {isGeneratingScenes
              ? "Generating 5 distinct Cloudflare 9:16 images & rendering FFmpeg MP4..."
              : "FFmpeg is encoding 5 scenes + synced voiceover audio + Devanagari/English captions..."}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            Server-side H.264 9:16 MP4 (30 FPS · AAC Audio)
          </p>
        </div>
      ) : renderedVideoUrl ? (
        <div className="space-y-3">
          <div className="relative mx-auto max-w-[310px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-black shadow-xl">
            <video
              ref={videoPlayerRef}
              key={renderedVideoUrl}
              src={mediaUrl(renderedVideoUrl)}
              controls
              autoPlay
              muted={isPreviewMuted}
              loop
              playsInline
              className="aspect-[9/16] w-full object-cover"
            />
            <button
              type="button"
              onClick={handleTogglePreviewSound}
              className="absolute right-2.5 top-2.5 flex items-center gap-1.5 rounded-full border border-white/25 bg-black/75 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md transition hover:bg-teal-600"
            >
              {isPreviewMuted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-amber-400" />
                  Tap for Sound
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  Audio Playing
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
              FFmpeg H.264 MP4 · 9:16 HD
            </span>
            <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
              {post.videoDurationSec || 15}s · {uniqueImagesCount || 1} Scenes
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-1 font-medium text-emerald-400">
              <Mic className="h-3 w-3" />
              Synced {post.language} Audio + Captions
            </span>
          </div>

          <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Publish Targets (Review &amp; Confirm Before Posting)
              </span>
              <PlatformPublishSelector
                selected={activePlatforms}
                onChange={updatePlatforms}
                publishResults={post.publishResults}
                hasVideo={Boolean(renderedVideoUrl)}
                compact
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={mediaUrl(renderedVideoUrl)}
                download={`postlok-reel-9x16-${post._id}.mp4`}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] hover:border-teal-500/40"
              >
                <Download className="h-3.5 w-3.5" />
                Download 9:16 (.MP4)
              </a>

              {onPublishVideoToPlatforms ? (
                <button
                  type="button"
                  disabled={isPublishingVideo}
                  onClick={handlePublishVideo}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                >
                  {isPublishingVideo ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Publish Reel ({activePlatforms.map((p) => p.toUpperCase()).join(" + ")})
                </button>
              ) : null}
            </div>

            {post.publishResults && Object.keys(post.publishResults).length > 0 ? (
              <PublishOutcomesList publishResults={post.publishResults} compact />
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 p-6 text-center">
          <Film className="mb-2 h-6 w-6 text-teal-400" />
          <p className="text-xs font-medium text-[var(--text-primary)]">
            {hasRenderableAssets
              ? "Click below to render your FFmpeg 9:16 MP4 Reel with synced audio & captions"
              : "Click 'Make 5 Scenes + FFmpeg MP4' above to build all 5 visuals & video"}
          </p>
        </div>
      )}

      {renderError ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-400">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{renderError}</span>
        </div>
      ) : null}

      {/* Dynamic Scene Storyboard Strip */}
      <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {scenes.length || 5}-Scene Storyboard (Combined Into 1 FFmpeg MP4)
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">
            Edit any scene caption, voiceover or prompt then click Re-render MP4
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
          {scenes.slice(0, 9).map((sc, idx) => {
            const active = idx === selectedSceneIdx;
            return (
              <button
                key={sc.sceneNumber || idx}
                type="button"
                onClick={() => setSelectedSceneIdx(idx)}
                className={`group relative overflow-hidden rounded-xl border text-left transition ${
                  active
                    ? "border-teal-500 ring-2 ring-teal-500/30"
                    : "border-[var(--border-subtle)] hover:border-teal-500/40"
                }`}
              >
                <div className="aspect-[9/16] w-full bg-[var(--bg-surface)]">
                  {sc.imageUrl ? (
                    <img
                      src={mediaUrl(sc.imageUrl)}
                      alt={`Scene ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[10px] text-[var(--text-muted)]">
                      #{idx + 1}
                    </div>
                  )}
                </div>
                <span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  S{idx + 1}
                </span>
                {sc.videoClipUrl ? (
                  <span className="absolute right-1 top-1 rounded bg-teal-500/90 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
                    AI Motion
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {activeScene ? (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10px] text-[var(--text-muted)]">
                  Scene {selectedSceneIdx + 1} Screen Caption
                </label>
                <input
                  type="text"
                  value={activeScene.caption || ""}
                  onChange={(e) =>
                    handleUpdateScene(selectedSceneIdx, {
                      caption: e.target.value,
                    })
                  }
                  className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-teal-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-[var(--text-muted)]">
                  Glow Highlight Word
                </label>
                <input
                  type="text"
                  value={activeScene.highlightWord || ""}
                  onChange={(e) =>
                    handleUpdateScene(selectedSceneIdx, {
                      highlightWord: e.target.value,
                    })
                  }
                  placeholder="Power word"
                  className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-amber-500 outline-none focus:border-teal-500 dark:text-amber-300"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[10px] text-[var(--text-muted)]">
                Scene {selectedSceneIdx + 1} Spoken Voiceover Narration (MP3 Audio)
              </label>
              <input
                type="text"
                value={activeScene.voiceoverLine || activeScene.caption || ""}
                onChange={(e) =>
                  handleUpdateScene(selectedSceneIdx, {
                    voiceoverLine: e.target.value,
                  })
                }
                className="min-h-[38px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] text-[var(--text-muted)]">
                Scene {selectedSceneIdx + 1} Cloudflare FLUX Image Prompt
              </label>
              <textarea
                rows={2}
                value={activeScene.imagePrompt || ""}
                onChange={(e) =>
                  handleUpdateScene(selectedSceneIdx, {
                    imagePrompt: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[11px] leading-relaxed text-[var(--text-secondary)] outline-none focus:border-teal-500"
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Motion Style, Caption Style & Video Prompt */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            Transition &amp; Camera Style
          </label>
          <select
            value={motionStyle}
            onChange={(e) => setMotionStyle(e.target.value as VideoMotionStyle)}
            className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none"
          >
            {VIDEO_MOTION_STYLES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            Caption Animation Style
          </label>
          <select
            value={captionStyle}
            onChange={(e) => setCaptionStyle(e.target.value as CaptionStyle)}
            className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none"
          >
            {CAPTION_STYLES.map((cs) => (
              <option key={cs.id} value={cs.id}>
                {cs.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-[11px] text-[var(--text-muted)]">
              AI Video Direction Prompt
            </label>
            <button
              type="button"
              onClick={handleCopyVideoPrompt}
              className="flex items-center gap-1 text-[11px] font-medium text-teal-400 hover:underline"
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" /> Copy
                </>
              )}
            </button>
          </div>
          <input
            type="text"
            value={videoPrompt}
            onChange={(e) => setVideoPrompt(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none"
          />
        </div>
      </div>

      {/* Top-of-Video Opening Hook Title (Shown First 2.8s at Top) */}
      <div>
        <div className="mb-1 flex items-center justify-between">
          <label className="text-[11px] font-medium text-[var(--text-muted)]">
            Opening Top-of-Video Hook Banner (First 0–2.8s · Big Centered Title)
          </label>
          <span className="text-[10px] text-[var(--text-muted)]">
            3–6 punchy words
          </span>
        </div>
        <input
          type="text"
          value={hookOverlay}
          onChange={(e) => {
            setHookOverlay(e.target.value);
            onVideoPlanChange?.({ videoHookOverlay: e.target.value });
          }}
          placeholder="e.g. 90% लोग यह गलती करते हैं"
          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-teal-500"
        />
      </div>

      {/* Caption Pill Highlight Color & Music Bed Mood */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            Caption Pill Highlight Color
          </label>
          <div className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3">
            {CAPTION_ACCENT_PRESETS.map((preset) => (
              <button
                key={preset.hex}
                type="button"
                title={preset.label}
                onClick={() => setAccentColor(preset.hex)}
                className={`h-5 w-5 rounded-full border-2 transition ${
                  accentColor.toLowerCase() === preset.hex.toLowerCase()
                    ? "scale-110 border-white ring-2 ring-teal-500"
                    : "border-transparent opacity-80 hover:opacity-100"
                }`}
                style={{ backgroundColor: preset.hex }}
              />
            ))}
            <input
              type="color"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="ml-auto h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
              title="Custom hex accent"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            Background Music Mood (Auto-Ducked)
          </label>
          <select
            value={audioMood}
            onChange={(e) => setAudioMood(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none"
          >
            {AUDIO_MOOD_OPTIONS.map((mood) => (
              <option key={mood} value={mood}>
                {mood}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Optional Real Human Voiceover Mic Recorder & Audio Upload (100% Free Original Brand Voice) */}
      <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-[var(--text-primary)]">
              {customVoiceoverDataUrl
                ? `Using Your Audio: ${customVoiceoverName || "Custom Voiceover"}`
                : "Voiceover Source: Bold Male Studio-Mastered Flow"}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {customVoiceoverDataUrl
                ? "Your uploaded/recorded voice is studio-EQ'd with natural breaths preserved & smooth ducked music."
                : "Upload your own audio file or record live here — PostLok mixes YOUR exact voice directly into the MP4."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {customVoiceoverDataUrl ? (
              <>
                <audio
                  controls
                  src={customVoiceoverDataUrl}
                  className="h-8 max-w-[180px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCustomVoiceoverDataUrl("");
                    setCustomVoiceoverName("");
                  }}
                  title="Remove custom recording & use AI Brand Voice"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            ) : null}

            <label className="flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition hover:border-teal-500/40">
              <Upload className="h-3.5 w-3.5 text-teal-400" />
              {customVoiceoverDataUrl ? "Replace Audio" : "Upload Audio"}
              <input
                type="file"
                accept="audio/*"
                disabled={isRendering || isGeneratingScenes}
                onChange={(e) => void handleUploadCustomVoice(e)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={isRendering || isGeneratingScenes}
              onClick={() => void handleToggleMicRecording()}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                isRecordingMic
                  ? "animate-pulse border-rose-500 bg-rose-600 text-white"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-teal-500/40"
              }`}
            >
              {isRecordingMic ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  Stop Recording
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5 text-rose-400" />
                  {customVoiceoverDataUrl ? "Re-record Mic" : "Record My Voice"}
                </>
              )}
            </button>
          </div>
        </div>

        {(voiceWarningMsg ||
          (!customVoiceoverDataUrl &&
            voiceStatus?.hasSavedVoiceSample &&
            !voiceStatus.localTtsConfigured)) ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              {voiceWarningMsg ||
                "You have a Brand Voice sample saved, but automatic voice cloning requires LOCAL_TTS_URL (running backend/voice-clone-server). Click Upload Audio or Record My Voice right above to put your exact real voice directly into this video."}
            </span>
          </div>
        ) : null}

        {combinedSpokenScript ? (
          <div className="space-y-1.5 rounded-lg border border-teal-500/20 bg-[var(--bg-surface)]/85 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-teal-400">
                Read This Script in One Smooth Flow
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(combinedSpokenScript);
                  setCopiedVoiceScript(true);
                  setTimeout(() => setCopiedVoiceScript(false), 1800);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:border-teal-500/40"
              >
                {copiedVoiceScript ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-primary)]">
              &ldquo;{combinedSpokenScript}&rdquo;
            </p>
            <p className="text-[10px] text-[var(--text-muted)]">
              Read continuously with confidence — your natural mid-sentence breaths are preserved automatically.
            </p>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        disabled={isRendering || isGeneratingScenes || !hasRenderableAssets}
        onClick={handleRenderFfmpegMp4}
        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-4 text-xs font-semibold text-white shadow-md shadow-teal-500/20 transition hover:from-teal-500 hover:to-emerald-500 disabled:opacity-50"
      >
        {isRendering ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            FFmpeg Encoding 9:16 MP4 Reel...
          </>
        ) : (
          <>
            <Wand2 className="h-4 w-4" />
            {renderedVideoUrl
              ? "Re-render 9:16 MP4 Reel with FFmpeg"
              : "Render 9:16 MP4 Reel with FFmpeg (Free)"}
          </>
        )}
      </button>
    </div>
  );
}
