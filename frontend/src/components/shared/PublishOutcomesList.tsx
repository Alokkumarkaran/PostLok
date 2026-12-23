"use client";

import React from "react";
import { CheckCircle2, Clock, ExternalLink, XCircle } from "lucide-react";
import type { PublishTargetPlatform } from "@shared/constants";
import type {
  PlatformPublishEntry,
  PlatformPublishOutcome,
} from "@shared/types";
import { PLATFORM_META } from "./PlatformPublishSelector";

const ORDERED_PLATFORMS: PublishTargetPlatform[] = [
  "facebook",
  "instagram",
  "youtube",
];

interface MergedPlatformStatus {
  platform: PublishTargetPlatform;
  ok: boolean;
  statusLabel: string;
  postUrl?: string;
  error?: string;
}

/**
 * Displays clear per-platform publish outcomes (which channels succeeded with live links
 * and which channels failed with their exact API/config errors).
 */
export function PublishOutcomesList({
  publishResults,
  outcomes,
  compact = false,
}: {
  publishResults?: Partial<Record<PublishTargetPlatform, PlatformPublishEntry>>;
  outcomes?: PlatformPublishOutcome[] | null;
  compact?: boolean;
}) {
  const byPlatform = new Map<PublishTargetPlatform, MergedPlatformStatus>();

  if (publishResults) {
    for (const plat of ORDERED_PLATFORMS) {
      const entry = publishResults[plat];
      if (!entry) continue;
      const isOk = entry.status === "posted" || entry.status === "scheduled";
      byPlatform.set(plat, {
        platform: plat,
        ok: isOk,
        statusLabel:
          entry.status === "scheduled"
            ? "Scheduled"
            : isOk
              ? "Published"
              : "Failed",
        postUrl: entry.postUrl,
        error: entry.error,
      });
    }
  }

  if (Array.isArray(outcomes)) {
    for (const out of outcomes) {
      byPlatform.set(out.platform, {
        platform: out.platform,
        ok: out.ok,
        statusLabel:
          out.status === "scheduled"
            ? "Scheduled"
            : out.ok
              ? "Published"
              : "Failed",
        postUrl: out.postUrl,
        error: out.error,
      });
    }
  }

  const items = ORDERED_PLATFORMS.map((p) => byPlatform.get(p)).filter(
    (x): x is MergedPlatformStatus => Boolean(x)
  );

  if (items.length === 0) return null;

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      {items.map((item) => {
        const meta = PLATFORM_META[item.platform];
        return (
          <div
            key={item.platform}
            className={`flex flex-wrap items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              item.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/35 bg-rose-500/10 text-rose-300"
            }`}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2">
              {item.ok ? (
                item.statusLabel === "Scheduled" ? (
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                )
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {compact ? meta.shortLabel : meta.label}
                  </span>
                  <span
                    className={`rounded px-1.5 py-px text-[10px] font-bold uppercase ${
                      item.ok
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {item.statusLabel}
                  </span>
                </div>
                {!item.ok && item.error ? (
                  <p className="mt-0.5 break-words text-[11px] text-rose-300/95">
                    {item.error}
                  </p>
                ) : null}
              </div>
            </div>

            {item.ok && item.postUrl ? (
              <a
                href={item.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                View Live
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
