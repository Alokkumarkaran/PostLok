"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  ASPECT_RATIOS,
  IMAGE_MODEL_OPTIONS,
  IMAGE_STYLES,
  LANGUAGES,
  LENGTH_PRESETS,
  PLATFORMS,
  STRUCTURAL_FRAMEWORKS,
  TONES,
  type AspectRatio,
  type ContentLanguage,
  type ImageModelId,
  type ImageStyle,
  type LengthPreset,
  type SocialPlatform,
} from "@shared/constants";
import type {
  BrandVoiceDTO,
  ExtractedUrlPostDTO,
  StudioGenerateInput,
} from "@shared/types";

interface StudioControlsProps {
  value: StudioGenerateInput;
  customKeywordsText: string;
  onCustomKeywordsTextChange: (text: string) => void;
  voices: BrandVoiceDTO[];
  isGenerating: boolean;
  isExtractingUrl?: boolean;
  extractedSource?: ExtractedUrlPostDTO | null;
  onExtractUrl?: (url: string) => void;
  onChange: (patch: Partial<StudioGenerateInput>) => void;
  onSubmit: () => void;
}

const QUICK_IDEAS = [
  {
    label: "Hindi: Real Truth Hook",
    language: "Hindi" as ContentLanguage,
    text: "ज़्यादातर छोटे बिज़नेस और क्रिएटर्स लोगो और वेबसाइट पर लाखों खर्च कर देते हैं, लेकिन ग्राहकों के सवालों का जवाब समय पर नहीं देते। असल ग्रोथ भरोसे से आती है, दिखावे से नहीं।",
  },
  {
    label: "Growth Contrarian",
    language: "English" as ContentLanguage,
    text: "Why posting 3 times a day kills your organic reach, and what happens when you switch to 4 deeply honest stories a week.",
  },
  {
    label: "Hinglish Story",
    language: "Hinglish" as ContentLanguage,
    text: "Har creator ko lagta hai fancy camera se growth hoti hai, par asli game pehle 125 characters ka hook aur simple human connection hai.",
  },
] as const;

export function StudioControls({
  value,
  customKeywordsText,
  onCustomKeywordsTextChange,
  voices,
  isGenerating,
  isExtractingUrl,
  extractedSource,
  onExtractUrl,
  onChange,
  onSubmit,
}: StudioControlsProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const canSubmit =
    value.mode === "url"
      ? Boolean(value.postUrl?.trim() || value.inputRaw.trim())
      : Boolean(value.inputRaw.trim());

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm sm:p-5">
      {/* Mode Switcher */}
      <div className="mb-3.5 grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-1">
        <button
          type="button"
          onClick={() => onChange({ mode: "idea" })}
          className={`min-h-[42px] rounded-lg px-2 text-xs font-semibold transition sm:text-sm ${
            value.mode === "idea"
              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          From Idea
        </button>
        <button
          type="button"
          onClick={() => onChange({ mode: "repurpose" })}
          className={`min-h-[42px] rounded-lg px-2 text-xs font-semibold transition sm:text-sm ${
            value.mode === "repurpose"
              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          Rewrite Text
        </button>
        <button
          type="button"
          onClick={() => onChange({ mode: "url" })}
          className={`flex min-h-[42px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition sm:text-sm ${
            value.mode === "url"
              ? "bg-[var(--bg-surface)] text-indigo-400 shadow-sm"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Link2 className="h-3.5 w-3.5 shrink-0" />
          From Link
        </button>
      </div>

      {/* Instant Language Selector (Always Visible, 1-Tap Hindi / Hinglish / English) */}
      <div className="mb-3.5">
        <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
          Output Language
        </label>
        <div className="grid grid-cols-3 gap-1.5">
          {LANGUAGES.map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => onChange({ language: lang as ContentLanguage })}
              className={`min-h-[42px] rounded-xl border text-xs font-semibold transition ${
                value.language === lang
                  ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-500 dark:text-indigo-300"
                  : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {lang}
              {lang === "Hindi" ? " (हिंदी)" : ""}
            </button>
          ))}
        </div>
      </div>

      {/* Primary Input Box OR Post URL Extractor */}
      {value.mode === "url" ? (
        <div className="mb-3.5 space-y-2.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Paste Any Specific Post / Video Link (100% Free)
              </label>
              <span className="text-[10px] text-emerald-400 font-semibold">
                YT · X · Reddit · Bluesky · Web
              </span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={value.postUrl || ""}
                onChange={(e) => onChange({ postUrl: e.target.value })}
                placeholder="https://youtube.com/watch?v=... or https://x.com/.../status/..."
                className="min-h-[44px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-indigo-500 sm:text-sm"
              />
              {onExtractUrl ? (
                <button
                  type="button"
                  disabled={isExtractingUrl || !value.postUrl?.trim()}
                  onClick={() => onExtractUrl(value.postUrl!.trim())}
                  className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/12 px-3.5 text-xs font-semibold text-indigo-400 transition hover:bg-indigo-500/20 disabled:opacity-50"
                >
                  {isExtractingUrl ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  {isExtractingUrl ? "Extracting..." : "Analyze Link"}
                </button>
              ) : null}
            </div>
          </div>

          {extractedSource ? (
            <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-semibold uppercase text-emerald-400">
                  Extracted {extractedSource.platform} · {extractedSource.provider}
                </span>
                {extractedSource.analysis ? (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                    Worthiness: {extractedSource.analysis.worthinessScore}/100
                  </span>
                ) : null}
              </div>
              {extractedSource.analysis ? (
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">
                    {extractedSource.analysis.coreTopic}:
                  </strong>{" "}
                  {extractedSource.analysis.whyItPerformed}
                </p>
              ) : null}
            </div>
          ) : null}

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] font-medium text-[var(--text-muted)]">
                Extracted Post Text (optional — auto-fetched on Generate if blank)
              </label>
              <span className="text-[10px] text-[var(--text-muted)]">
                {value.inputRaw.length} chars
              </span>
            </div>
            <textarea
              rows={4}
              value={value.inputRaw}
              onChange={(e) => onChange({ inputRaw: e.target.value })}
              placeholder="Click 'Analyze Link' to preview the extracted post/transcript first, or click Generate below to extract + analyze + rewrite + build 9:16 Reel automatically..."
              className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition focus:border-indigo-500"
            />
          </div>
        </div>
      ) : (
        <div className="mb-3.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              {value.mode === "idea"
                ? "Your Idea, Topic, or Observation"
                : "Paste Existing Post to Rewrite"}
            </label>
            <span className="text-[11px] text-[var(--text-muted)]">
              {value.inputRaw.length} chars
            </span>
          </div>

          {value.mode === "idea" ? (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_IDEAS.map((idea) => (
                <button
                  key={idea.label}
                  type="button"
                  onClick={() =>
                    onChange({ inputRaw: idea.text, language: idea.language })
                  }
                  className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-indigo-500/40 hover:text-[var(--text-primary)]"
                >
                  + {idea.label}
                </button>
              ))}
            </div>
          ) : null}

          <textarea
            rows={5}
            value={value.inputRaw}
            onChange={(e) => onChange({ inputRaw: e.target.value })}
            placeholder={
              value.mode === "idea"
                ? "Write a rough thought in Hindi or English... PostLok turns it into an engaging scroll-stop post & Reel."
                : "Paste any post or news snippet here. PostLok strips the structure and crafts a 100% original human post..."
            }
            className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition focus:border-indigo-500"
          />
        </div>
      )}

      {/* Generate CTA */}
      <button
        type="button"
        disabled={isGenerating || !canSubmit}
        onClick={onSubmit}
        className="mb-3.5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-sm font-semibold text-white shadow-md shadow-indigo-500/20 transition hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Sparkles className="h-4 w-4" />
        {isGenerating
          ? "Crafting Post, Visuals & Reel..."
          : value.mode === "url"
            ? "Fetch Link, Rewrite & Build Visual/Reel"
            : "Generate Post & Visual"}
      </button>

      {/* Clean Collapsible Advanced Options (Both Mobile & Desktop) */}
      <button
        type="button"
        onClick={() => setAdvancedOpen((o) => !o)}
        className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-indigo-500/30"
      >
        <span className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <span className="truncate">
            Options: {value.platform.toUpperCase()} · {value.tone} ·{" "}
            {value.generateImage
              ? value.autoGenerateVideo
                ? "Auto 9:16 · 5-Scene Reel"
                : `${value.aspectRatio} Visual`
              : "Text Only"}
          </span>
        </span>
        {advancedOpen ? (
          <ChevronUp className="h-4 w-4 shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0" />
        )}
      </button>

      {advancedOpen ? (
        <div className="mt-3.5 space-y-3.5 border-t border-[var(--border-subtle)] pt-3.5">
          {/* Platform & Length */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Platform
              </label>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                {PLATFORMS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onChange({ platform: p as SocialPlatform })}
                    className={`min-h-[40px] rounded-xl border px-1 text-xs font-medium capitalize transition ${
                      value.platform === p
                        ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-500 dark:text-indigo-300"
                        : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)]"
                    }`}
                  >
                    {p === "x" ? "X" : p === "youtube" ? "YouTube" : p}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Post Length
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {LENGTH_PRESETS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => onChange({ length: l.id as LengthPreset })}
                    className={`min-h-[40px] rounded-xl border px-2 text-xs font-medium transition ${
                      value.length === l.id
                        ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-500 dark:text-indigo-300"
                        : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)]"
                    }`}
                  >
                    {l.id === "short" ? "Short" : l.id === "medium" ? "Medium" : "Deep"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Brand Voice & Framework */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Brand Voice
              </label>
              <select
                value={value.brandVoiceId || ""}
                onChange={(e) =>
                  onChange({ brandVoiceId: e.target.value || undefined })
                }
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
              >
                <option value="">Default Human Strategist</option>
                {voices.map((v) => (
                  <option key={v._id} value={v._id}>
                    {v.name} {v.isDefault ? "(Default)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Hook Framework
              </label>
              <select
                value={value.framework}
                onChange={(e) => onChange({ framework: e.target.value })}
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
              >
                <option value="Auto-Rotate">Auto-Rotate (Anti-Repetition)</option>
                {STRUCTURAL_FRAMEWORKS.map((fw) => (
                  <option key={fw.id} value={fw.name}>
                    {fw.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Tone & Custom Keywords */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Tone
              </label>
              <select
                value={value.tone}
                onChange={(e) => onChange({ tone: e.target.value })}
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
              >
                {TONES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Keywords (comma-separated)
              </label>
              <input
                type="text"
                value={customKeywordsText}
                onChange={(e) => onCustomKeywordsTextChange(e.target.value)}
                placeholder="organic reach, creator growth"
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Visual Settings */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-indigo-400" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Generate AI Visual
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={value.generateImage}
                onClick={() => onChange({ generateImage: !value.generateImage })}
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition ${
                  value.generateImage ? "bg-indigo-600" : "bg-zinc-600/50"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                    value.generateImage ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            {value.generateImage ? (
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    value={value.imageStyle}
                    onChange={(e) =>
                      onChange({ imageStyle: e.target.value as ImageStyle })
                    }
                    className="min-h-[40px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs outline-none"
                  >
                    {IMAGE_STYLES.map((style) => (
                      <option key={style} value={style}>
                        {style}
                      </option>
                    ))}
                  </select>

                  <div className="grid grid-cols-4 gap-1">
                    {ASPECT_RATIOS.map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() =>
                          onChange({ aspectRatio: ratio as AspectRatio })
                        }
                        className={`min-h-[40px] rounded-lg border text-xs font-medium transition ${
                          value.aspectRatio === ratio
                            ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-400"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {IMAGE_MODEL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onChange({ imageModel: opt.id as ImageModelId })
                      }
                      className={`min-h-[40px] rounded-xl border px-2.5 py-1.5 text-left transition ${
                        value.imageModel === opt.id
                          ? "border-indigo-500/50 bg-indigo-500/12 text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-semibold">
                          {opt.label}
                        </span>
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-medium text-indigo-400">
                          {opt.badge}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>

                {/* Auto-Generate Animated Video Toggle */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/8 px-3 py-2.5">
                  <div className="min-w-0 flex items-start gap-2">
                    <Film className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold text-[var(--text-primary)]">
                        Auto 9:16 Reels Video (5 Cloudflare Images)
                      </span>
                      <span className="block text-[10px] text-[var(--text-muted)]">
                        Auto-sets 9:16 ratio, generates 5 Cloudflare FLUX scenes &amp; builds animated Reel
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(value.autoGenerateVideo)}
                    onClick={() => {
                      const next = !value.autoGenerateVideo;
                      onChange({
                        autoGenerateVideo: next,
                        ...(next ? { aspectRatio: "9:16" } : {}),
                      });
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                      value.autoGenerateVideo ? "bg-indigo-600" : "bg-zinc-600/50"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                        value.autoGenerateVideo ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
