"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Edit3, Mic2, Plus, Star, Trash2, X } from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useToast } from "@frontend/components/layout/ToastProvider";
import {
  LANGUAGES,
  PLATFORMS,
  type ContentLanguage,
  type SocialPlatform,
} from "@shared/constants";
import type { BrandVoiceDTO } from "@shared/types";
import { apiFetch } from "@frontend/lib/apiClient";

interface VoiceFormState {
  name: string;
  pageHandle: string;
  targetAudience: string;
  toneGuidelines: string;
  bannedWordsText: string;
  defaultLanguage: ContentLanguage;
  defaultPlatform: SocialPlatform;
  isDefault: boolean;
}

const EMPTY_FORM: VoiceFormState = {
  name: "",
  pageHandle: "",
  targetAudience: "",
  toneGuidelines: "",
  bannedWordsText: "",
  defaultLanguage: "English",
  defaultPlatform: "facebook",
  isDefault: false,
};

export default function VoicesPage() {
  const { toast } = useToast();
  const [voices, setVoices] = useState<BrandVoiceDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<VoiceFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadVoices = useCallback(async () => {
    try {
      const res = await apiFetch("/api/voices");
      const data = await res.json();
      if (Array.isArray(data.voices)) setVoices(data.voices);
    } catch {
      toast({ title: "Failed to load brand voices", kind: "error" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadVoices();
  }, [loadVoices]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (v: BrandVoiceDTO) => {
    setEditingId(v._id);
    setForm({
      name: v.name,
      pageHandle: v.pageHandle || "",
      targetAudience: v.targetAudience,
      toneGuidelines: v.toneGuidelines,
      bannedWordsText: (v.bannedWords || []).join(", "),
      defaultLanguage: v.defaultLanguage || "English",
      defaultPlatform: v.defaultPlatform || "facebook",
      isDefault: v.isDefault,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        pageHandle: form.pageHandle,
        targetAudience: form.targetAudience,
        toneGuidelines: form.toneGuidelines,
        bannedWords: form.bannedWordsText
          .split(",")
          .map((w) => w.trim())
          .filter(Boolean),
        defaultLanguage: form.defaultLanguage,
        defaultPlatform: form.defaultPlatform,
        isDefault: form.isDefault,
      };

      const res = await apiFetch(
        editingId ? `/api/voices/${editingId}` : "/api/voices",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save brand voice");

      toast({
        title: editingId ? "Brand voice updated" : "Brand voice created",
        kind: "success",
      });
      setModalOpen(false);
      await loadVoices();
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Error",
        kind: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await apiFetch(`/api/voices/${id}`, { method: "DELETE" });
    if (res.ok) {
      setVoices((prev) => prev.filter((v) => v._id !== id));
      toast({ title: "Brand voice deleted", kind: "info" });
    }
  };

  const handleSetDefault = async (id: string) => {
    const res = await apiFetch(`/api/voices/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDefault: true }),
    });
    if (res.ok) {
      toast({ title: "Default brand voice updated", kind: "success" });
      await loadVoices();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold tracking-tight sm:text-2xl">
            <Mic2 className="h-5 w-5 text-indigo-400" />
            Brand Voice Presets
            <ActiveCollectionBadge />
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Define audience personas, tone rules, and custom banned words applied across Studio and the Analysis Agent.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          New Brand Voice
        </button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl bg-[var(--bg-surface)]"
            />
          ))}
        </div>
      ) : voices.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-10 text-center">
          <p className="text-sm font-medium">No Brand Voice presets yet</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Create your first Page persona to lock in audience tone, language, and banned cliché filters.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {voices.map((v) => (
            <div
              key={v._id}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-base font-semibold">
                        {v.name}
                      </h2>
                      {v.isDefault ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-400">
                          <Check className="h-3 w-3" /> Default
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {v.pageHandle || "No handle"} · {v.defaultPlatform} ·{" "}
                      {v.defaultLanguage}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    {!v.isDefault ? (
                      <button
                        type="button"
                        title="Set as Default"
                        onClick={() => handleSetDefault(v._id)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                      >
                        <Star className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      title="Edit Voice"
                      onClick={() => openEdit(v)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete Voice"
                      onClick={() => handleDelete(v._id)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-xs">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    Audience:{" "}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {v.targetAudience}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {v.toneGuidelines}
                </p>

                {v.bannedWords && v.bannedWords.length > 0 ? (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {v.bannedWords.map((w) => (
                      <span
                        key={w}
                        className="rounded-md bg-rose-500/10 px-2 py-0.5 text-[10px] text-rose-400"
                      >
                        Ban: {w}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-4">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xl sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">
                {editingId ? "Edit Brand Voice" : "Create Brand Voice"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!editingId ? (
              <div className="mb-3 space-y-1.5">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  1-Click Starter Personas
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    {
                      label: "Founder Straight Talk",
                      name: "Founder Straight Talk",
                      targetAudience: "Builders, solo founders & creators",
                      toneGuidelines: "Direct, honest lived lessons, zero corporate fluff, short punchy lines.",
                      bannedWordsText: "hustle, 10x, crush it, synergy",
                      defaultLanguage: "English" as ContentLanguage,
                    },
                    {
                      label: "Hinglish Storyteller",
                      name: "Hinglish Everyday Creator",
                      targetAudience: "Urban Indian youth, freelancers & tech learners",
                      toneGuidelines: "Warm conversational Hinglish like chatting with a smart friend over chai.",
                      bannedWordsText: "game-changer, delve, unlock",
                      defaultLanguage: "Hinglish" as ContentLanguage,
                    },
                  ].map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          name: tpl.name,
                          targetAudience: tpl.targetAudience,
                          toneGuidelines: tpl.toneGuidelines,
                          bannedWordsText: tpl.bannedWordsText,
                          defaultLanguage: tpl.defaultLanguage,
                        }))
                      }
                      className="min-h-[34px] rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 text-[11px] font-medium text-indigo-400 hover:bg-indigo-500/20"
                    >
                      + {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <form onSubmit={handleSave} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Voice Name
                  </label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Founder Straight Talk"
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Page Name / Handle
                  </label>
                  <input
                    value={form.pageHandle}
                    onChange={(e) =>
                      setForm({ ...form, pageHandle: e.target.value })
                    }
                    placeholder="e.g. PostLok Daily"
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Target Audience
                </label>
                <input
                  required
                  value={form.targetAudience}
                  onChange={(e) =>
                    setForm({ ...form, targetAudience: e.target.value })
                  }
                  placeholder="e.g. Solo founders, creators, and small business builders in India"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Tone &amp; Style Guidelines
                </label>
                <textarea
                  required
                  rows={3}
                  value={form.toneGuidelines}
                  onChange={(e) =>
                    setForm({ ...form, toneGuidelines: e.target.value })
                  }
                  placeholder="e.g. Direct, story-driven, zero corporate jargon, relatable everyday analogies..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Default Language
                  </label>
                  <select
                    value={form.defaultLanguage}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        defaultLanguage: e.target.value as ContentLanguage,
                      })
                    }
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Default Platform
                  </label>
                  <select
                    value={form.defaultPlatform}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        defaultPlatform: e.target.value as SocialPlatform,
                      })
                    }
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm capitalize outline-none"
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
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Extra Banned Words (comma-separated)
                </label>
                <input
                  value={form.bannedWordsText}
                  onChange={(e) =>
                    setForm({ ...form, bannedWordsText: e.target.value })
                  }
                  placeholder="e.g. hustle, 10x, crush it, mindset shift"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={form.isDefault}
                  onChange={(e) =>
                    setForm({ ...form, isDefault: e.target.checked })
                  }
                  className="h-4 w-4 accent-indigo-600"
                />
                Set as Default Brand Voice for Studio &amp; Agent
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] px-4 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Preset"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
