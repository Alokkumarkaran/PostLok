"use client";

import React, { useState } from "react";
import { Download, Loader2, RefreshCw, Wand2 } from "lucide-react";
import {
  AI_MODELS,
  ASPECT_RATIOS,
  IMAGE_MODEL_OPTIONS,
  IMAGE_STYLES,
  type AspectRatio,
  type ImageModelId,
  type ImageStyle,
} from "@shared/constants";
import type { GeneratedPostDTO } from "@shared/types";
import { mediaUrl } from "@frontend/lib/apiClient";

interface VisualStudioCardProps {
  post: GeneratedPostDTO;
  isGeneratingImage: boolean;
  onRegenerateImage: (opts: {
    imagePrompt: string;
    imageStyle: ImageStyle;
    aspectRatio: AspectRatio;
    imageModel: ImageModelId;
    tweakInstruction?: string;
  }) => void;
}

const QUICK_TWEAKS = [
  "Darker moody lighting",
  "Remove all text",
  "Add bold 3-word hook overlay",
  "Warmer golden hour editorial feel",
];

export function VisualStudioCard({
  post,
  isGeneratingImage,
  onRegenerateImage,
}: VisualStudioCardProps) {
  const [prompt, setPrompt] = useState(post.imagePrompt || "");
  const [style, setStyle] = useState<ImageStyle>(post.imageStyle || "Editorial Photography");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(post.aspectRatio || "4:5");
  const [model, setModel] = useState<ImageModelId>(() => {
    const used = post.imageModelUsed;
    const valid = IMAGE_MODEL_OPTIONS.some((o) => o.id === used);
    return valid ? (used as ImageModelId) : AI_MODELS.imageDefault;
  });
  const [tweak, setTweak] = useState("");

  React.useEffect(() => {
    setPrompt(post.imagePrompt || "");
    if (post.imageStyle) setStyle(post.imageStyle);
    if (post.aspectRatio) setAspectRatio(post.aspectRatio);
  }, [post._id, post.imagePrompt, post.imageStyle, post.aspectRatio]);

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
            Smart Visual Studio
          </span>
          <p className="text-xs text-[var(--text-muted)]">
            Model: {post.imageModelUsed || model}
          </p>
        </div>

        {post.imageUrl ? (
          <a
            href={mediaUrl(post.imageUrl)}
            download={`pulsecraft-${post._id}.png`}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs font-medium text-[var(--text-primary)] transition hover:border-indigo-500/40"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </a>
        ) : null}
      </div>

      {/* Rendered Image Display */}
      {post.imageUrl ? (
        <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
          <img
            src={mediaUrl(post.imageUrl)}
            alt="Generated visual"
            className="max-h-[440px] w-full object-contain"
          />
        </div>
      ) : (
        <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 text-center">
          <Wand2 className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
          <p className="text-xs text-[var(--text-muted)]">
            No visual rendered yet. Click below to generate an original feed image.
          </p>
        </div>
      )}

      {/* Independent Controls */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <select
          value={style}
          onChange={(e) => setStyle(e.target.value as ImageStyle)}
          className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-2.5 text-xs text-[var(--text-primary)] outline-none"
        >
          {IMAGE_STYLES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={aspectRatio}
          onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
          className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-2.5 text-xs text-[var(--text-primary)] outline-none"
        >
          {ASPECT_RATIOS.map((r) => (
            <option key={r} value={r}>
              Ratio {r}
            </option>
          ))}
        </select>

        <select
          value={model}
          onChange={(e) => setModel(e.target.value as ImageModelId)}
          className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-2.5 text-xs text-[var(--text-primary)] outline-none"
        >
          {IMAGE_MODEL_OPTIONS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label} ({m.badge})
            </option>
          ))}
        </select>
      </div>

      {/* Art Direction Prompt */}
      <div>
        <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Visual Prompt
        </label>
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-2.5 text-xs leading-relaxed text-[var(--text-primary)] outline-none focus:border-indigo-500"
        />
      </div>

      {/* Quick Tweak Chips + Custom Tweak Input */}
      <div>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {QUICK_TWEAKS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setTweak(chip)}
              className={`min-h-[34px] rounded-full border px-2.5 text-[11px] transition ${
                tweak === chip
                  ? "border-indigo-500 bg-indigo-500/15 text-indigo-400"
                  : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {chip}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={tweak}
            onChange={(e) => setTweak(e.target.value)}
            placeholder="Custom tweak (e.g. Darker moody lighting, Remove all text)"
            className="min-h-[44px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={isGeneratingImage || !prompt.trim()}
            onClick={() =>
              onRegenerateImage({
                imagePrompt: prompt,
                imageStyle: style,
                aspectRatio,
                imageModel: model,
                tweakInstruction: tweak,
              })
            }
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {isGeneratingImage ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {post.imageUrl ? "Regenerate Image" : "Generate Image"}
          </button>
        </div>
      </div>
    </div>
  );
}
