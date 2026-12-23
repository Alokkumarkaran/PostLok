"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Share2,
  ShieldCheck,
  Sparkles,
  Video,
  X,
} from "lucide-react";
import { useToast } from "@frontend/components/layout/ToastProvider";
import {
  LANGUAGES,
  PLATFORMS,
  type ContentLanguage,
  type PublishTargetPlatform,
  type SocialPlatform,
} from "@shared/constants";
import type { CollectionVerifyResultDTO } from "@shared/types";
import {
  useCollections,
  type CollectionUpsertPayload,
} from "./CollectionProvider";

type ModalTab = "profile" | "facebook" | "instagram" | "youtube";

export function CollectionModal() {
  const { toast } = useToast();
  const {
    modalOpen,
    editingCollection,
    palette,
    createCollection,
    updateCollection,
    verifyCollection,
    closeModal,
  } = useCollections();

  const [tab, setTab] = useState<ModalTab>("profile");
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] =
    useState<CollectionVerifyResultDTO | null>(null);

  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("#6366f1");
  const [defaultLanguage, setDefaultLanguage] =
    useState<ContentLanguage>("Hindi");
  const [defaultPlatform, setDefaultPlatform] =
    useState<SocialPlatform>("facebook");
  const [publishPlatforms, setPublishPlatforms] = useState<
    PublishTargetPlatform[]
  >(["facebook"]);
  const [useEnvFallback, setUseEnvFallback] = useState(false);

  const [fbPageId, setFbPageId] = useState("");
  const [fbToken, setFbToken] = useState("");
  const [fbClearToken, setFbClearToken] = useState(false);
  const [showFbToken, setShowFbToken] = useState(false);

  const [igAccountId, setIgAccountId] = useState("");
  const [igToken, setIgToken] = useState("");
  const [igClearToken, setIgClearToken] = useState(false);
  const [showIgToken, setShowIgToken] = useState(false);

  const [ytClientId, setYtClientId] = useState("");
  const [ytClientSecret, setYtClientSecret] = useState("");
  const [ytRefreshToken, setYtRefreshToken] = useState("");
  const [ytClearSecret, setYtClearSecret] = useState(false);
  const [ytClearRefresh, setYtClearRefresh] = useState(false);
  const [ytPrivacy, setYtPrivacy] = useState<"public" | "unlisted" | "private">(
    "public"
  );
  const [ytCategoryId, setYtCategoryId] = useState("22");
  const [showYtSecret, setShowYtSecret] = useState(false);
  const [showYtRefresh, setShowYtRefresh] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    setTab("profile");
    setVerifyResult(null);
    setFbToken("");
    setIgToken("");
    setYtClientSecret("");
    setYtRefreshToken("");
    setFbClearToken(false);
    setIgClearToken(false);
    setYtClearSecret(false);
    setYtClearRefresh(false);
    setShowFbToken(false);
    setShowIgToken(false);
    setShowYtSecret(false);
    setShowYtRefresh(false);

    if (editingCollection) {
      setName(editingCollection.name);
      setHandle(editingCollection.handle || "");
      setDescription(editingCollection.description || "");
      setColor(editingCollection.color || "#6366f1");
      setDefaultLanguage(editingCollection.defaultLanguage || "Hindi");
      setDefaultPlatform(editingCollection.defaultPlatform || "facebook");
      setPublishPlatforms(
        editingCollection.publishPlatforms?.length
          ? editingCollection.publishPlatforms
          : ["facebook"]
      );
      setUseEnvFallback(Boolean(editingCollection.useEnvFallback));
      setFbPageId(
        editingCollection.platforms.facebook.source === "collection"
          ? editingCollection.platforms.facebook.pageId
          : ""
      );
      setIgAccountId(
        editingCollection.platforms.instagram.source === "collection"
          ? editingCollection.platforms.instagram.accountId
          : ""
      );
      setYtClientId("");
      setYtPrivacy(editingCollection.platforms.youtube.privacyStatus || "public");
      setYtCategoryId(editingCollection.platforms.youtube.categoryId || "22");
    } else {
      setName("");
      setHandle("");
      setDescription("");
      setColor(palette[Math.floor(Math.random() * palette.length)] || "#6366f1");
      setDefaultLanguage("Hindi");
      setDefaultPlatform("facebook");
      setPublishPlatforms(["facebook", "instagram", "youtube"]);
      setUseEnvFallback(false);
      setFbPageId("");
      setIgAccountId("");
      setYtClientId("");
      setYtPrivacy("public");
      setYtCategoryId("22");
    }
  }, [modalOpen, editingCollection, palette]);

  const togglePublishTarget = (p: PublishTargetPlatform) => {
    setPublishPlatforms((prev) => {
      if (prev.includes(p)) {
        const next = prev.filter((item) => item !== p);
        return next.length > 0 ? next : [p];
      }
      return [...prev, p];
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast({
        title: "Collection name is required",
        kind: "error",
      });
      setTab("profile");
      return;
    }

    setSaving(true);
    try {
      const payload: CollectionUpsertPayload = {
        name: name.trim(),
        handle: handle.trim(),
        description: description.trim(),
        color,
        defaultLanguage,
        defaultPlatform,
        publishPlatforms,
        ...(editingCollection?.isDefault ? { useEnvFallback } : {}),
        facebook: {
          ...(editingCollection
            ? fbPageId.trim() || editingCollection.platforms.facebook.source === "collection"
              ? { pageId: fbPageId.trim() }
              : {}
            : { pageId: fbPageId.trim() }),
          ...(fbToken.trim() ? { pageAccessToken: fbToken.trim() } : {}),
          ...(fbClearToken ? { clearToken: true } : {}),
        },
        instagram: {
          ...(editingCollection
            ? igAccountId.trim() ||
              editingCollection.platforms.instagram.source === "collection"
              ? { accountId: igAccountId.trim() }
              : {}
            : { accountId: igAccountId.trim() }),
          ...(igToken.trim() ? { accessToken: igToken.trim() } : {}),
          ...(igClearToken ? { clearToken: true } : {}),
        },
        youtube: {
          ...(ytClientId.trim() ? { clientId: ytClientId.trim() } : {}),
          ...(ytClientSecret.trim() ? { clientSecret: ytClientSecret.trim() } : {}),
          ...(ytRefreshToken.trim() ? { refreshToken: ytRefreshToken.trim() } : {}),
          ...(ytClearSecret ? { clearClientSecret: true } : {}),
          ...(ytClearRefresh ? { clearRefreshToken: true } : {}),
          privacyStatus: ytPrivacy,
          categoryId: ytCategoryId.trim() || "22",
        },
      };

      if (editingCollection) {
        await updateCollection(editingCollection._id, payload);
        toast({
          title: `Updated "${name.trim()}"`,
          description: "Collection settings and credentials saved cleanly.",
          kind: "success",
        });
      } else {
        await createCollection(payload);
        toast({
          title: `Created & switched to "${name.trim()}"`,
          description: "This collection is completely isolated with its own posts, watchlist & automation.",
          kind: "success",
        });
      }
      closeModal();
    } catch (err) {
      toast({
        title: "Failed to save collection",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    if (!editingCollection) return;
    setVerifying(true);
    try {
      const res = await verifyCollection(editingCollection._id);
      setVerifyResult(res);
      toast({
        title: "Live verification complete",
        description: `FB: ${res.facebook.ok ? "OK" : "—"} · IG: ${res.instagram.ok ? "OK" : "—"} · YT: ${res.youtube.ok ? "OK" : "—"}`,
        kind: "info",
      });
    } catch (err) {
      toast({
        title: "Verification failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setVerifying(false);
    }
  };

  const initials = (name || "PL")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  return (
    <AnimatePresence>
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeModal}
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-md"
                  style={{ backgroundColor: color }}
                >
                  {initials || "PL"}
                </div>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-base font-bold">
                    {editingCollection
                      ? `Manage "${editingCollection.name}"`
                      : "New Account Collection"}
                  </h2>
                  <p className="truncate text-xs text-[var(--text-muted)]">
                    Combine one Facebook Page, Instagram &amp; YouTube Shorts channel in an isolated workspace.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-4 py-2">
              {(
                [
                  { id: "profile", label: "Brand Profile", icon: Sparkles },
                  { id: "facebook", label: "Facebook Page", icon: Share2 },
                  { id: "instagram", label: "Instagram", icon: Camera },
                  { id: "youtube", label: "YouTube Shorts", icon: Video },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                const dot =
                  item.id === "facebook"
                    ? editingCollection?.platforms.facebook.configured
                    : item.id === "instagram"
                      ? editingCollection?.platforms.instagram.configured
                      : item.id === "youtube"
                        ? editingCollection?.platforms.youtube.configured
                        : false;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                      active
                        ? "bg-[var(--bg-surface)] text-indigo-400 shadow-sm ring-1 ring-indigo-500/30"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                    {dot ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* End-to-End Security & Combination Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-emerald-500/[0.06] px-4 py-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
                <Lock className="h-3 w-3 shrink-0" />
                Zero-Leakage Vault: RSA-OAEP-256 Wire + AES-256-GCM MongoDB Encryption
              </span>
              <div className="flex items-center gap-1 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() => setTab("facebook")}
                  className={`rounded px-1.5 py-0.5 font-semibold ${
                    editingCollection?.platforms.facebook.configured || (fbPageId.trim() && fbToken.trim())
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                  }`}
                >
                  FB
                </button>
                <span className="text-[var(--text-muted)]">+</span>
                <button
                  type="button"
                  onClick={() => setTab("instagram")}
                  className={`rounded px-1.5 py-0.5 font-semibold ${
                    editingCollection?.platforms.instagram.configured || (igAccountId.trim() && (igToken.trim() || fbToken.trim()))
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                  }`}
                >
                  IG
                </button>
                <span className="text-[var(--text-muted)]">+</span>
                <button
                  type="button"
                  onClick={() => setTab("youtube")}
                  className={`rounded px-1.5 py-0.5 font-semibold ${
                    editingCollection?.platforms.youtube.configured || (ytClientId.trim() && ytClientSecret.trim() && ytRefreshToken.trim())
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                  }`}
                >
                  YT
                </button>
              </div>
            </div>

            {/* Form Body */}
            <form
              onSubmit={handleSave}
              className="flex-1 space-y-4 overflow-y-auto p-5"
            >
              {tab === "profile" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Collection / Brand Name *
                      </label>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Tech Bites Hindi"
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Shared Handle / Page Name
                      </label>
                      <input
                        value={handle}
                        onChange={(e) => setHandle(e.target.value)}
                        placeholder="e.g. @techbiteshindi"
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Niche / Description
                    </label>
                    <input
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="e.g. Daily AI & tech news reels for Indian creators"
                      className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      Accent Color (shown in Navbar Switcher)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {palette.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setColor(hex)}
                          className={`h-8 w-8 rounded-xl transition ${
                            color === hex
                              ? "scale-110 ring-2 ring-white ring-offset-2 ring-offset-[var(--bg-surface)]"
                              : "opacity-80 hover:opacity-100"
                          }`}
                          style={{ backgroundColor: hex }}
                          aria-label={`Select color ${hex}`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Default Language
                      </label>
                      <select
                        value={defaultLanguage}
                        onChange={(e) =>
                          setDefaultLanguage(e.target.value as ContentLanguage)
                        }
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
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
                        Default Writing Platform
                      </label>
                      <select
                        value={defaultPlatform}
                        onChange={(e) =>
                          setDefaultPlatform(e.target.value as SocialPlatform)
                        }
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm capitalize outline-none"
                      >
                        {PLATFORMS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      Default Publish Targets for this Collection
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(["facebook", "instagram", "youtube"] as const).map((p) => {
                        const selected = publishPlatforms.includes(p);
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => togglePublishTarget(p)}
                            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition ${
                              selected
                                ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-400"
                                : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 text-[var(--text-secondary)]"
                            }`}
                          >
                            <CheckCircle2
                              className={`h-3.5 w-3.5 ${
                                selected ? "opacity-100" : "opacity-30"
                              }`}
                            />
                            {p}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {editingCollection?.isDefault ? (
                    <label className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 text-xs">
                      <input
                        type="checkbox"
                        checked={useEnvFallback}
                        onChange={(e) => setUseEnvFallback(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-indigo-600"
                      />
                      <span>
                        <strong className="text-[var(--text-primary)]">
                          Fallback to server .env credentials
                        </strong>
                        <span className="mt-0.5 block text-[var(--text-muted)]">
                          Only enabled on the primary collection so existing backend `.env` Facebook/Instagram/YouTube keys keep working seamlessly.
                        </span>
                      </span>
                    </label>
                  ) : (
                    <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 p-3 text-xs text-emerald-600 dark:text-emerald-300">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Strictly isolated collection: never uses `.env` keys or credentials from any other collection. Posts, watchlist, voices &amp; automation stay 100% separate.
                      </span>
                    </div>
                  )}
                </div>
              ) : null}

              {tab === "facebook" ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 text-xs">
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">
                        Facebook Page Status:{" "}
                      </span>
                      <span
                        className={
                          editingCollection?.platforms.facebook.configured
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }
                      >
                        {editingCollection?.platforms.facebook.configured
                          ? editingCollection.platforms.facebook.source === "env"
                            ? "Active (via server .env)"
                            : "Active (custom collection keys)"
                          : "Not connected"}
                      </span>
                    </div>
                    {editingCollection?.platforms.facebook.hasToken ? (
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        Token: {editingCollection.platforms.facebook.tokenMasked}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Facebook Page ID
                    </label>
                    <input
                      value={fbPageId}
                      onChange={(e) => setFbPageId(e.target.value)}
                      placeholder={
                        editingCollection?.platforms.facebook.source === "env"
                          ? `Currently using .env (${editingCollection.platforms.facebook.pageId})`
                          : "Numeric Page ID e.g. 123456789012345"
                      }
                      className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                        <Lock className="h-3 w-3 text-emerald-400" />
                        Facebook Page Access Token
                      </label>
                      {editingCollection?.platforms.facebook.source === "collection" &&
                      editingCollection.platforms.facebook.hasToken ? (
                        <button
                          type="button"
                          onClick={() => setFbClearToken((v) => !v)}
                          className="text-[11px] text-rose-400 hover:underline"
                        >
                          {fbClearToken ? "Keep existing token" : "Clear saved token"}
                        </button>
                      ) : null}
                    </div>
                    <div className="relative">
                      <input
                        type={showFbToken ? "text" : "password"}
                        value={fbToken}
                        onChange={(e) => setFbToken(e.target.value)}
                        placeholder={
                          editingCollection?.platforms.facebook.hasToken
                            ? "Leave blank to keep existing token"
                            : "Paste Meta Page Access Token (EAA...)"
                        }
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 pl-3 pr-10 text-sm outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowFbToken((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        {showFbToken ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Required permissions: pages_show_list, pages_read_engagement, pages_manage_posts.
                    </p>
                  </div>

                  {verifyResult ? (
                    <div
                      className={`rounded-xl border p-3 text-xs ${
                        verifyResult.facebook.ok
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                      }`}
                    >
                      {verifyResult.facebook.message}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {tab === "instagram" ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 text-xs">
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">
                        Instagram Status:{" "}
                      </span>
                      <span
                        className={
                          editingCollection?.platforms.instagram.configured
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }
                      >
                        {editingCollection?.platforms.instagram.configured
                          ? editingCollection.platforms.instagram.viaLinkedFacebookPage
                            ? "Auto-linked via this collection's Facebook Page"
                            : editingCollection.platforms.instagram.source === "env"
                              ? "Active (via server .env)"
                              : "Active (custom collection keys)"
                          : "Not connected"}
                      </span>
                    </div>
                    {editingCollection?.platforms.instagram.hasToken ? (
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        Token: {editingCollection.platforms.instagram.tokenMasked}
                      </span>
                    ) : null}
                  </div>

                  <p className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs text-[var(--text-secondary)]">
                    Tip: If your Instagram Professional account is linked to this collection&apos;s Facebook Page, you can leave both fields blank and PostLok will auto-discover it cleanly!
                  </p>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Instagram Account ID (optional)
                    </label>
                    <input
                      value={igAccountId}
                      onChange={(e) => setIgAccountId(e.target.value)}
                      placeholder="e.g. 17841400000000000"
                      className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                        <Lock className="h-3 w-3 text-emerald-400" />
                        Instagram Access Token (optional)
                      </label>
                      {editingCollection?.platforms.instagram.source === "collection" &&
                      editingCollection.platforms.instagram.hasToken ? (
                        <button
                          type="button"
                          onClick={() => setIgClearToken((v) => !v)}
                          className="text-[11px] text-rose-400 hover:underline"
                        >
                          {igClearToken ? "Keep existing token" : "Clear saved token"}
                        </button>
                      ) : null}
                    </div>
                    <div className="relative">
                      <input
                        type={showIgToken ? "text" : "password"}
                        value={igToken}
                        onChange={(e) => setIgToken(e.target.value)}
                        placeholder="Leave blank to reuse this collection's FB token"
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 pl-3 pr-10 text-sm outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowIgToken((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        {showIgToken ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {verifyResult ? (
                    <div
                      className={`rounded-xl border p-3 text-xs ${
                        verifyResult.instagram.ok
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                      }`}
                    >
                      {verifyResult.instagram.message}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {tab === "youtube" ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 text-xs">
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">
                        YouTube Shorts Status:{" "}
                      </span>
                      <span
                        className={
                          editingCollection?.platforms.youtube.configured
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }
                      >
                        {editingCollection?.platforms.youtube.configured
                          ? editingCollection.platforms.youtube.source === "env"
                            ? "Active (via server .env)"
                            : "Active (custom collection keys)"
                          : "Not connected"}
                      </span>
                    </div>
                    {editingCollection?.platforms.youtube.hasClientId ? (
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        ID: {editingCollection.platforms.youtube.clientIdMasked}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Google OAuth Client ID
                    </label>
                    <input
                      value={ytClientId}
                      onChange={(e) => setYtClientId(e.target.value)}
                      placeholder={
                        editingCollection?.platforms.youtube.hasClientId
                          ? "Leave blank to keep existing Client ID"
                          : "xxxxx.apps.googleusercontent.com"
                      }
                      className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                          <Lock className="h-3 w-3 text-emerald-400" />
                          Client Secret
                        </label>
                        {editingCollection?.platforms.youtube.source === "collection" &&
                        editingCollection.platforms.youtube.hasClientSecret ? (
                          <button
                            type="button"
                            onClick={() => setYtClearSecret((v) => !v)}
                            className="text-[11px] text-rose-400 hover:underline"
                          >
                            {ytClearSecret ? "Keep" : "Clear"}
                          </button>
                        ) : null}
                      </div>
                      <div className="relative">
                        <input
                          type={showYtSecret ? "text" : "password"}
                          value={ytClientSecret}
                          onChange={(e) => setYtClientSecret(e.target.value)}
                          placeholder={
                            editingCollection?.platforms.youtube.hasClientSecret
                              ? "Saved — leave blank to keep"
                              : "GOCSPX-..."
                          }
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 pl-3 pr-10 text-sm outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowYtSecret((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                        >
                          {showYtSecret ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                          <Lock className="h-3 w-3 text-emerald-400" />
                          OAuth Refresh Token
                        </label>
                        {editingCollection?.platforms.youtube.source === "collection" &&
                        editingCollection.platforms.youtube.hasRefreshToken ? (
                          <button
                            type="button"
                            onClick={() => setYtClearRefresh((v) => !v)}
                            className="text-[11px] text-rose-400 hover:underline"
                          >
                            {ytClearRefresh ? "Keep" : "Clear"}
                          </button>
                        ) : null}
                      </div>
                      <div className="relative">
                        <input
                          type={showYtRefresh ? "text" : "password"}
                          value={ytRefreshToken}
                          onChange={(e) => setYtRefreshToken(e.target.value)}
                          placeholder={
                            editingCollection?.platforms.youtube.hasRefreshToken
                              ? "Saved — leave blank to keep"
                              : "1//04..."
                          }
                          className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 pl-3 pr-10 text-sm outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowYtRefresh((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                        >
                          {showYtRefresh ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Shorts Privacy
                      </label>
                      <select
                        value={ytPrivacy}
                        onChange={(e) =>
                          setYtPrivacy(
                            e.target.value as "public" | "unlisted" | "private"
                          )
                        }
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
                      >
                        <option value="public">Public</option>
                        <option value="unlisted">Unlisted</option>
                        <option value="private">Private</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Category ID (22 = People &amp; Blogs)
                      </label>
                      <input
                        value={ytCategoryId}
                        onChange={(e) => setYtCategoryId(e.target.value)}
                        placeholder="22"
                        className="min-h-[42px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
                      />
                    </div>
                  </div>

                  {verifyResult ? (
                    <div
                      className={`rounded-xl border p-3 text-xs ${
                        verifyResult.youtube.ok
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                      }`}
                    >
                      {verifyResult.youtube.message}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
                <div>
                  {editingCollection ? (
                    <button
                      type="button"
                      onClick={() => void handleVerify()}
                      disabled={verifying}
                      className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-indigo-500/40 disabled:opacity-50"
                    >
                      {verifying ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      Verify Saved Tokens
                    </button>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    {editingCollection ? "Save Collection" : "Create & Switch"}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
