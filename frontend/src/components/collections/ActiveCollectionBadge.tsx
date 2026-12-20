"use client";

import React from "react";
import Link from "next/link";
import { useCollections } from "./CollectionProvider";

export function ActiveCollectionBadge() {
  const { activeCollection } = useCollections();
  if (!activeCollection) return null;

  return (
    <Link
      href="/collections"
      title={`Currently working inside "${activeCollection.name}". Click to manage collections.`}
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] transition hover:border-indigo-500/40 hover:text-[var(--text-primary)]"
    >
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: activeCollection.color || "#6366f1" }}
      />
      <span className="max-w-[140px] truncate">{activeCollection.name}</span>
    </Link>
  );
}
