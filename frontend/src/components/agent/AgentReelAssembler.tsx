"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Download,
  Film,
  Images,
  Loader2,
  Mic,
  Send,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import {
  CAPTION_STYLES,
  type CaptionStyle,
  type PublishTargetPlatform,
} from "@shared/constants";
import { PlatformPublishSelector } from "@frontend/components/shared/PlatformPublishSelector";
import { PublishOutcomesList } from "@frontend/components/shared/PublishOutcomesList";
import type {
  GeneratedPostDTO,
  PlatformPublishOutcome,
} from "@shared/types";
import { apiFetch, mediaUrl } from "@frontend/lib/apiClient";

interface AgentReelAssemblerProps {
  latestPost: GeneratedPostDTO | null;
  onPostUpdated?: (post: GeneratedPostDTO) => void;
  onNotify?: (opts: {
    title: string;
    description?: string;
    kind?: "success" | "error" | "info";
  }) => void;
}

export function AgentReelAssembler({
  latestPost,
  onPostUpdated,
  onNotify,
}: AgentReelAssemblerProps) {
  const [busyMode, setBusyMode] = useState<"idle" | "scenes" | "render">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>("typing");
  const [publishPlatforms, setPublishPlatforms] = useState<PublishTargetPlatform[]>([
    "facebook",
    "instagram",
    "youtube",
  ]);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  if (!latestPost) return null;

  const scenes = latestPost.videoScenes || [];
  const videoUrl = latestPost.videoUrl || "";
  const busy = busyMode !== "idle";

  const handleRebuildMp4 = async (regenerateScenes: boolean) => {
    setBusyMode(regenerateScenes ? "scenes" : "render");
    setErrorMsg("");

    try {
      if (regenerateScenes || scenes.filter((s) => s.imageUrl).length < 4) {
        const res = await apiFetch("/api/studio/video-scenes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            postId: latestPost._id,
            hookLine: latestPost.hookLine,
            postBody: latestPost.postBody,
            engagementCta: latestPost.engagementCta,
            imagePrompt: latestPost.imagePrompt,
            language: latestPost.language,
            imageStyle: latestPost.imageStyle,
            preferredMotionStyle: latestPost.videoMotionStyle,
            regeneratePlan: regenerateScenes || scenes.length < 4,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Scene + MP4 generation failed");

        onPostUpdated?.({
          ...latestPost,
          imageUrl: data.imageUrl || latestPost.imageUrl,
          videoUrl: data.videoUrl || latestPost.videoUrl,
          videoDurationSec:
            data.videoPlan?.videoDurationSec || latestPost.videoDurationSec,
          videoScenes: data.videoPlan?.videoScenes || scenes,
          videoPrompt: data.videoPlan?.videoPrompt || latestPost.videoPrompt,
          narrationScript:
            data.videoPlan?.narrationScript || latestPost.narrationScript,
        });

        onNotify?.({
          title: "Agent 5-Scene FFmpeg MP4 Ready!",
          description: "All 5 Cloudflare scenes + synced audio combined cleanly.",
          kind: "success",
        });
      } else {
        const res = await apiFetch("/api/studio/video-render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            postId: latestPost._id,
            scenes,
            fallbackImageUrl: latestPost.imageUrl,
            language: latestPost.language,
            hookOverlay: latestPost.videoHookOverlay,
            motionStyle: latestPost.videoMotionStyle,
            captionStyle,
            accentColor: latestPost.videoAccentColor,
            videoPrompt: latestPost.videoPrompt,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "FFmpeg MP4 render failed");

        onPostUpdated?.({
          ...latestPost,
          videoUrl: data.videoUrl,
          videoDurationSec: data.durationSec,
        });

        onNotify?.({
          title: "Agent FFmpeg 9:16 MP4 Rebuilt!",
          description: `${data.durationSec}s MP4 (${data.sceneCount} scenes, ${data.voiceoverCount} audio clips).`,
          kind: "success",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "FFmpeg MP4 render failed";
      setErrorMsg(msg);
      onNotify?.({
        title: "Reel build error",
        description: msg,
        kind: "error",
      });
    } finally {
      setBusyMode("idle");
    }
  };

  const handlePublishReel = async () => {
    if (!videoUrl) return;
    setIsPublishing(true);
    try {
      const res = await apiFetch(`/api/vault/${latestPost._id}/publish-video`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoUrl, platforms: publishPlatforms }),
      });
      const data = (await res.json()) as {
        post?: GeneratedPostDTO;
        outcomes?: PlatformPublishOutcome[];
        error?: string;
      };
      if (data.post) onPostUpdated?.(data.post);
      if (!res.ok) throw new Error(data.error || "Reel publish failed");

      const summary = Array.isArray(data.outcomes)
        ? data.outcomes
            .map((o) =>
              o.ok
                ? `${o.platform.toUpperCase()}: Posted`
                : `${o.platform.toUpperCase()}: ${o.error || "Failed"}`
            )
            .join(" · ")
        : "Published";
      const anyFailed = data.outcomes?.some((o) => !o.ok);

      onNotify?.({
        title: anyFailed
          ? "Reel published with partial warnings"
          : "Agent 9:16 MP4 Reel Published!",
        description: summary,
        kind: anyFailed ? "info" : "success",
      });
    } catch (err) {
      onNotify?.({
        title: "Reel upload failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-teal-500/25 bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Film className="h-4 w-4 shrink-0 text-teal-400" />
            <h2 className="font-display text-sm font-semibold sm:text-base">
              Latest Auto-Generated 9:16 FFmpeg MP4 Reel
            </h2>
            <span className="rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-400">
              {latestPost.language} · {scenes.filter((s) => s.imageUrl).length || 1} Scenes
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
            {latestPost.hookLine}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={captionStyle}
            onChange={(e) => setCaptionStyle(e.target.value as CaptionStyle)}
            aria-label="Caption animation style"
            className="min-h-[38px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-2.5 text-xs text-[var(--text-primary)] outline-none"
          >
            {CAPTION_STYLES.map((cs) => (
              <option key={cs.id} value={cs.id}>
                {cs.label}
              </option>
            ))}
          </select>

          <Link
            href={`/studio?postId=${latestPost._id}`}
            className="flex min-h-[38px] items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-primary)] hover:border-teal-500/40"
          >
            Edit in Studio
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleRebuildMp4(true)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3 text-xs font-semibold text-amber-500 transition hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
          >
            {busyMode === "scenes" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Images className="h-3.5 w-3.5" />
            )}
            Regenerate 5 Scenes + MP4
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleRebuildMp4(false)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-semibold text-white transition hover:bg-teal-500 disabled:opacity-50"
          >
            {busyMode === "render" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            {videoUrl ? "Re-render FFmpeg MP4" : "Render FFmpeg MP4 Reel"}
          </button>
        </div>
      </div>

      {busy ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-teal-500/25 bg-teal-500/8 p-3 text-xs font-semibold text-teal-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          {busyMode === "scenes"
            ? "Generating dynamic Cloudflare 9:16 visuals & rendering FFmpeg H.264 MP4..."
            : `FFmpeg rendering 9:16 MP4 with synced ${latestPost.language} audio & captions...`}
        </div>
      ) : null}

      {errorMsg ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
          {errorMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          {scenes.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
              {scenes.slice(0, 9).map((sc, idx) => (
                <div
                  key={sc.sceneNumber || idx}
                  className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40"
                >
                  <div className="relative aspect-[9/16] w-full bg-[var(--bg-subtle)]">
                    {sc.imageUrl ? (
                      <img
                        src={mediaUrl(sc.imageUrl)}
                        alt={`Scene ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[10px] text-[var(--text-muted)]">
                        S{idx + 1}
                      </div>
                    )}
                    <span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      {idx + 1}/{Math.min(scenes.length, 9)}
                    </span>
                  </div>
                  <p className="line-clamp-2 p-1.5 text-[10px] leading-tight text-[var(--text-secondary)]">
                    {sc.caption}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {latestPost.narrationScript ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-teal-400">
                <Mic className="h-3 w-3" />
                Synced Voiceover Script
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {latestPost.narrationScript}
              </p>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 p-3 lg:col-span-5">
          {videoUrl ? (
            <div className="w-full space-y-2.5">
              <div className="relative mx-auto max-w-[210px] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-black shadow-lg">
                <video
                  ref={videoRef}
                  key={videoUrl}
                  src={mediaUrl(videoUrl)}
                  controls
                  autoPlay
                  muted={isMuted}
                  loop
                  playsInline
                  className="aspect-[9/16] w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = !isMuted;
                    setIsMuted(next);
                    if (videoRef.current) {
                      videoRef.current.muted = next;
                      if (!next) void videoRef.current.play().catch(() => {});
                    }
                  }}
                  className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-teal-600"
                >
                  {isMuted ? (
                    <>
                      <VolumeX className="h-3 w-3 text-amber-400" />
                      Sound
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3 w-3 text-emerald-400" />
                      On
                    </>
                  )}
                </button>
              </div>

              <p className="text-center text-[11px] text-[var(--text-muted)]">
                FFmpeg 9:16 H.264 MP4 · {latestPost.videoDurationSec || 15}s ·{" "}
                {scenes.filter((s) => s.imageUrl).length || 1} Scenes
              </p>

              <div className="space-y-2">
                <PlatformPublishSelector
                  selected={publishPlatforms}
                  onChange={setPublishPlatforms}
                  publishResults={latestPost.publishResults}
                  hasVideo={Boolean(videoUrl)}
                  compact
                />

                <div className="flex flex-wrap gap-2">
                  <a
                    href={mediaUrl(videoUrl)}
                    download={`agent-reel-9x16-${latestPost._id}.mp4`}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save .MP4
                  </a>

                  <button
                    type="button"
                    disabled={isPublishing}
                    onClick={handlePublishReel}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                  >
                    {isPublishing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Post ({publishPlatforms.map((p) => p.toUpperCase()).join(" + ")})
                  </button>
                </div>

                {latestPost.publishResults &&
                Object.keys(latestPost.publishResults).length > 0 ? (
                  <PublishOutcomesList
                    publishResults={latestPost.publishResults}
                    compact
                  />
                ) : null}
              </div>
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              Click &ldquo;Render FFmpeg MP4 Reel&rdquo; to generate the 9:16 video for this post.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
