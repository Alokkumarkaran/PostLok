"use client";

import React from "react";
import Image from "next/image";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_MAP = {
  sm: { box: "h-8 w-8 rounded-lg", px: 28 },
  md: { box: "h-9 w-9 rounded-xl", px: 34 },
  lg: { box: "h-11 w-11 rounded-2xl", px: 42 },
  xl: { box: "h-16 w-16 rounded-2xl", px: 60 },
} as const;

export function BrandLogo({ size = "md", className = "" }: BrandLogoProps) {
  const cfg = SIZE_MAP[size];
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden border border-emerald-500/25 bg-[var(--bg-surface)]/95 p-0.5 shadow-md shadow-emerald-500/10 ring-1 ring-white/10 ${cfg.box} ${className}`}
    >
      <Image
        src="/android-chrome-192x192.png"
        alt="PostLok"
        width={cfg.px}
        height={cfg.px}
        priority
        className="h-full w-full object-contain"
      />
    </div>
  );
}
