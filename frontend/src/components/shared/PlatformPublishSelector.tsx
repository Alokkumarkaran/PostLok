"use client";

import React from "react";
import { AlertCircle, CheckCircle2, ExternalLink } from "lucide-react";
import { PUBLISH_PLATFORMS, type PublishTargetPlatform } from "@shared/constants";
import type { PlatformPublishEntry } from "@shared/types";

export const PLATFORM_META: Record<
  PublishTargetPlatform,
  {
    label: string;
    shortLabel: string;
    accentClass: string;
    activeClass: string;
  }
> = {
  facebook: {
    label: "Facebook Page",
    shortLabel: "Facebook",
    accentClass: "text-sky-400",
    activeClass: "border-sky-500/50 bg-sky-500/15 text-sky-400",
  },
  instagram: {
    label: "Instagram",
    shortLabel: "Instagram",
    accentClass: "text-pink-400",
    activeClass: "border-pink-500/50 bg-pink-500/15 text-pink-400",
  },
  youtube: {
    label: "YouTube Shorts",
    shortLabel: "YouTube",
    accentClass: "text-rose-400",
    activeClass: "border-rose-500/50 bg-rose-500/15 text-rose-400",
  },
};

export function PlatformPublishSelector({
  selected,
  onChange,
  publishResults,
  hasVideo = true,
  compact = false,
}: {
  selected: PublishTargetPlatform[];
  onChange: (next: PublishTargetPlatform[]) => void;
  publishResults?: Partial<Record<PublishTargetPlatform, PlatformPublishEntry>>;
  hasVideo?: boolean;
  compact?: boolean;
}) {
  const toggle = (plat: PublishTargetPlatform) => {
    const exists = selected.includes(plat);
    if (exists && selected.length === 1) {
      return; // Keep at least 1 platform selected
    }
    const next = exists
      ? selected.filter((p) => p !== plat)
      : [...selected, plat];
    onChange(next);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {PUBLISH_PLATFORMS.map((plat) => {
        const meta = PLATFORM_META[plat];
        const active = selected.includes(plat);
        const result = publishResults?.[plat];
        const ytNeedsVideo = plat === "youtube" && !hasVideo;

        return (
          <div key={plat} className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => toggle(plat)}
              title={
                result?.status === "failed" && result.error
                  ? `${meta.label} failed: ${result.error}`
                  : ytNeedsVideo
                    ? "YouTube Shorts requires a rendered 9:16 MP4 video"
                    : `Toggle ${meta.label}`
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border font-semibold transition ${
                compact ? "min-h-[34px] px-2.5 text-[11px]" : "min-h-[38px] px-3 text-xs"
              } ${
                active
                  ? meta.activeClass
                  : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  active ? "bg-current" : "bg-zinc-500/40"
                }`}
              />
              <span>{compact ? meta.shortLabel : meta.label}</span>
              {result?.status === "posted" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : result?.status === "failed" ? (
                <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
              ) : null}
            </button>

            {result?.status === "posted" && result.postUrl ? (
              <a
                href={result.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={`View live on ${meta.label}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
