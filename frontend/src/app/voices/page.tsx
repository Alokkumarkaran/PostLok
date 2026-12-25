"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Edit3,
  Mic,
  Mic2,
  Plus,
  Square,
  Star,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { ActiveCollectionBadge } from "@frontend/components/collections/ActiveCollectionBadge";
import { useConfirmDelete } from "@frontend/components/layout/ConfirmDeleteProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";
import {
  readAudioFileAsDataUrl,
  startMicRecording,
  type MicRecorderHandle,
} from "@frontend/lib/browserAudio";
import {
  CAPTION_ACCENT_PRESETS,
  CAPTION_STYLES,
  LANGUAGES,
  NARRATOR_PITCH_PRESETS,
  NARRATOR_VOICE_OPTIONS,
  PLATFORMS,
  type CaptionStyle,
  type ContentLanguage,
  type NarratorPitchPreset,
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
  narratorVoice: string;
  narratorPitch: NarratorPitchPreset;
  voiceSampleDataUrl: string;
  voiceSampleName: string;
  captionStyle: CaptionStyle;
  captionAccentColor: string;
  isDefault: boolean;
}

const VOICE_CLONE_SCRIPTS: Record<ContentLanguage, string> = {
  Hindi:
    "नमस्ते दोस्तों, आज हम एक ऐसी सच्चाई की बात कर रहे हैं जिसे ज्यादातर लोग नजरअंदाज कर देते हैं। जब आप किसी खबर या विचार को गहराई से समझते हैं, तभी आपको असली तस्वीर दिखती है। इसलिए हमेशा शांत दिमाग से सोचिए और पूरे आत्मविश्वास के साथ सही फैसला लीजिए।",
  Hinglish:
    "Namaste doston, aaj hum ek aisi real baat kar rahe hain jo zyada tar log miss kar dete hain. Jab aap kisi trend ya news ko calm mind aur clarity ke saath samajhte hain, tabhi aapko asli picture dikhti hai. Isliye hamesha confidence ke saath boliye aur sahi decision lijiye.",
  English:
    "Hey everyone, today we are looking at a simple truth that most people completely overlook. When you slow down and actually understand what is happening behind the headlines, the real picture becomes crystal clear. Stay sharp, trust the facts, and make your next move with confidence.",
};

const EMPTY_FORM: VoiceFormState = {
  name: "",
  pageHandle: "",
  targetAudience: "",
  toneGuidelines: "",
  bannedWordsText: "",
  defaultLanguage: "English",
  defaultPlatform: "facebook",
  narratorVoice: "auto",
  narratorPitch: "warm",
  voiceSampleDataUrl: "",
  voiceSampleName: "",
  captionStyle: "typing",
  captionAccentColor: "#fbbf24",
  isDefault: false,
};

export default function VoicesPage() {
  const { toast } = useToast();
  const { confirmDelete } = useConfirmDelete();
  const [voices, setVoices] = useState<BrandVoiceDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<VoiceFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [isRecordingSample, setIsRecordingSample] = useState(false);
  const [scriptLang, setScriptLang] = useState<ContentLanguage>("Hindi");
  const [copiedScript, setCopiedScript] = useState(false);
  const recorderRef = useRef<MicRecorderHandle | null>(null);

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
    setScriptLang("Hindi");
    setModalOpen(true);
  };

  const openEdit = (v: BrandVoiceDTO) => {
    setEditingId(v._id);
    setScriptLang(v.defaultLanguage || "Hindi");
    setForm({
      name: v.name,
      pageHandle: v.pageHandle || "",
      targetAudience: v.targetAudience,
      toneGuidelines: v.toneGuidelines,
      bannedWordsText: (v.bannedWords || []).join(", "),
      defaultLanguage: v.defaultLanguage || "English",
      defaultPlatform: v.defaultPlatform || "facebook",
      narratorVoice: v.narratorVoice || "auto",
      narratorPitch: v.narratorPitch || "warm",
      voiceSampleDataUrl: v.voiceSampleDataUrl || "",
      voiceSampleName: v.voiceSampleName || "",
      captionStyle: v.captionStyle || "typing",
      captionAccentColor: v.captionAccentColor || "#fbbf24",
      isDefault: v.isDefault,
    });
    setModalOpen(true);
  };

  const handleToggleSampleRecording = async () => {
    if (isRecordingSample) {
      recorderRef.current?.stop();
      setIsRecordingSample(false);
      return;
    }

    const handle = await startMicRecording({
      maxDurationMs: 25000,
      onComplete: (dataUrl) => {
        setIsRecordingSample(false);
        setForm((prev) => ({
          ...prev,
          voiceSampleDataUrl: dataUrl,
          voiceSampleName: "Mic Recording (Clone Sample)",
        }));
        toast({
          title: "Voice clone sample captured",
          description: "Save this Brand Voice to store your sample.",
          kind: "success",
        });
      },
      onError: (msg) => {
        setIsRecordingSample(false);
        toast({ title: "Mic recording failed", description: msg, kind: "error" });
      },
    });
    if (handle) {
      recorderRef.current = handle;
      setIsRecordingSample(true);
    }
  };

  const handleUploadSampleFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await readAudioFileAsDataUrl(file);
      setForm((prev) => ({
        ...prev,
        voiceSampleDataUrl: dataUrl,
        voiceSampleName: file.name,
      }));
      toast({
        title: "Voice sample uploaded",
        description: `${file.name} attached to this Brand Voice.`,
        kind: "success",
      });
    } catch (err) {
      toast({
        title: "Invalid audio file",
        description: err instanceof Error ? err.message : "Could not read file.",
        kind: "error",
      });
    }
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
        narratorVoice: form.narratorVoice,
        narratorPitch: form.narratorPitch,
        voiceSampleDataUrl: form.voiceSampleDataUrl,
        voiceSampleName: form.voiceSampleName,
        captionStyle: form.captionStyle,
        captionAccentColor: form.captionAccentColor,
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
    const voice = voices.find((v) => v._id === id);
    confirmDelete({
      title: "Delete Brand Voice?",
      description:
        "This permanently deletes the brand voice preset from MongoDB and unlinks it from existing posts.",
      itemLabel: voice?.name || "Brand Voice",
      details: [
        "Deletes BrandVoice preset from MongoDB",
        "Clears brandVoiceId references on existing posts",
      ],
      confirmLabel: "Delete Voice",
      onConfirm: async () => {
        const res = await apiFetch(`/api/voices/${id}`, { method: "DELETE" });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          toast({
            title: "Delete failed",
            description: data.error || "Could not delete brand voice.",
            kind: "error",
          });
          throw new Error(data.error || "Delete failed");
        }
        setVoices((prev) => prev.filter((v) => v._id !== id));
        toast({ title: "Brand voice deleted from database", kind: "info" });
      },
    });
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
            <Mic2 className="h-5 w-5 text-teal-400" />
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
          className="flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-500"
        >
          <Plus className="h-4 w-4" />
          New Brand Voice
        </button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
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
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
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
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-teal-400">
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
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    Reel Voice:{" "}
                  </span>
                  <span className="text-teal-400">
                    {NARRATOR_VOICE_OPTIONS.find(
                      (opt) => opt.id === (v.narratorVoice || "auto")
                    )?.label || v.narratorVoice}{" "}
                    · {v.narratorPitch || "warm"}
                  </span>
                  {v.voiceSampleDataUrl ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                      <Volume2 className="h-3 w-3" /> Clone Sample Ready
                    </span>
                  ) : null}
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
                      className="min-h-[34px] rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 text-[11px] font-medium text-teal-400 hover:bg-teal-500/20"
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
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-teal-500"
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
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-teal-500"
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
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none focus:border-teal-500"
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
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3 text-sm outline-none focus:border-teal-500"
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Reel Brand Voice Narrator (Free)
                  </label>
                  <select
                    value={form.narratorVoice}
                    onChange={(e) =>
                      setForm({ ...form, narratorVoice: e.target.value })
                    }
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
                  >
                    {NARRATOR_VOICE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Voice Warmth &amp; Cadence
                  </label>
                  <select
                    value={form.narratorPitch}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        narratorPitch: e.target.value as NarratorPitchPreset,
                      })
                    }
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 text-sm outline-none"
                  >
                    {NARRATOR_PITCH_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Phase 2: Free Local Voice-Cloning Sample & Caption Style Defaults */}
              <div className="space-y-3 rounded-xl border border-teal-500/20 bg-teal-500/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Clone Your Real Voice Sample (Optional · 100% Free via LOCAL_TTS_URL)
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Record or upload a clear 12–18s clip. Automatic AI cloning uses{" "}
                      <code className="text-[10px]">LOCAL_TTS_URL</code> ({" "}
                      <code className="text-[10px]">voice-clone-server</code>). Without it, use{" "}
                      <strong>Upload Audio / Record My Voice</strong> in Video Studio to mix your real voice directly.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleSampleRecording()}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                        isRecordingSample
                          ? "animate-pulse border-rose-500 bg-rose-600 text-white"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-teal-500/40"
                      }`}
                    >
                      {isRecordingSample ? (
                        <>
                          <Square className="h-3 w-3 fill-current" /> Stop
                        </>
                      ) : (
                        <>
                          <Mic className="h-3 w-3 text-rose-400" /> Record 15s
                        </>
                      )}
                    </button>
                    <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold hover:border-teal-500/40">
                      <Upload className="h-3 w-3 text-teal-400" /> Upload Audio
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={handleUploadSampleFile}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Reading Script / Teleprompter (What to Say While Recording) */}
                <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-teal-400">
                      Read This Aloud (12–18s · One Smooth Natural Take)
                    </span>
                    <div className="flex items-center gap-1">
                      {LANGUAGES.map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setScriptLang(lang)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                            scriptLang === lang
                              ? "bg-teal-500/20 text-teal-300 ring-1 ring-teal-500/40"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {lang}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(
                            VOICE_CLONE_SCRIPTS[scriptLang]
                          );
                          setCopiedScript(true);
                          setTimeout(() => setCopiedScript(false), 1800);
                        }}
                        className="ml-1 inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:border-teal-500/40"
                      >
                        {copiedScript ? (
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
                  </div>
                  <p className="rounded-md bg-[var(--bg-subtle)]/60 p-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                    &ldquo;{VOICE_CLONE_SCRIPTS[scriptLang]}&rdquo;
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Tips: Quiet room · Mic 15–20 cm away · Deep, confident, natural pace — speak smoothly without long pauses.
                  </p>
                </div>

                {form.voiceSampleDataUrl ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2">
                    <span className="truncate text-[11px] font-medium text-emerald-300">
                      {form.voiceSampleName || "Custom Voice Sample"}
                    </span>
                    <div className="flex items-center gap-2">
                      <audio
                        controls
                        src={form.voiceSampleDataUrl}
                        className="h-7 max-w-[190px]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            voiceSampleDataUrl: "",
                            voiceSampleName: "",
                          })
                        }
                        title="Remove voice sample"
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-rose-500/30 text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                      Default Reel Caption Style
                    </label>
                    <select
                      value={form.captionStyle}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          captionStyle: e.target.value as CaptionStyle,
                        })
                      }
                      className="min-h-[40px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs outline-none"
                    >
                      {CAPTION_STYLES.map((cs) => (
                        <option key={cs.id} value={cs.id}>
                          {cs.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                      Caption Highlight Pill Color
                    </label>
                    <div className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5">
                      {CAPTION_ACCENT_PRESETS.map((preset) => (
                        <button
                          key={preset.hex}
                          type="button"
                          title={preset.label}
                          onClick={() =>
                            setForm({ ...form, captionAccentColor: preset.hex })
                          }
                          className={`h-5 w-5 rounded-full border-2 transition ${
                            form.captionAccentColor.toLowerCase() ===
                            preset.hex.toLowerCase()
                              ? "scale-110 border-white ring-2 ring-teal-500"
                              : "border-transparent opacity-80 hover:opacity-100"
                          }`}
                          style={{ backgroundColor: preset.hex }}
                        />
                      ))}
                      <input
                        type="color"
                        value={form.captionAccentColor}
                        onChange={(e) =>
                          setForm({ ...form, captionAccentColor: e.target.value })
                        }
                        className="ml-auto h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                        title="Pick custom hex color"
                      />
                    </div>
                  </div>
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
                  className="h-4 w-4 accent-teal-600"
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
                  className="min-h-[44px] rounded-xl bg-teal-600 px-5 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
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
