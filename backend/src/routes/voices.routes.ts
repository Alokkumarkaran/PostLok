import { Router } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import { BrandVoice } from "../models/BrandVoice";
import { GeneratedPost } from "../models/GeneratedPost";
import { asyncHandler } from "../utils/apiHelpers";

const MAX_VOICE_SAMPLE_CHARS = 5_500_000;

function sanitizeVoiceSampleDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > MAX_VOICE_SAMPLE_CHARS) {
    throw new Error("Voice sample must be under ~4 MB (10-20 seconds recommended).");
  }
  if (!/^data:audio\/[a-z0-9.+-]+(?:;codecs=[^;]+)?;base64,/i.test(trimmed)) {
    throw new Error("Invalid audio data format for voice sample.");
  }
  return trimmed;
}

function sanitizeAccentColor(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return /^#[0-9a-f]{6}$/i.test(trimmed) ? trimmed : undefined;
}

export const voicesRouter = Router();

voicesRouter.get(
  "/",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured()) {
      return res.json({ voices: [], dbConfigured: false });
    }
    await connectToDatabase();
    const filter = req.collectionId ? { collectionId: req.collectionId } : {};
    const voices = await BrandVoice.find(filter)
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
    return res.json({ voices, dbConfigured: true });
  })
);

voicesRouter.post(
  "/",
  asyncHandler(async (req: ScopedRequest, res) => {
    await connectToDatabase();
    const collectionId = req.collectionId;
    const scope = collectionId ? { collectionId } : {};
    const body = (req.body || {}) as {
      name: string;
      pageHandle?: string;
      targetAudience: string;
      toneGuidelines: string;
      bannedWords?: string[] | string;
      defaultLanguage?: "English" | "Hinglish" | "Hindi";
      defaultPlatform?: "facebook" | "instagram" | "linkedin" | "x";
      narratorVoice?: string;
      narratorPitch?: "warm" | "natural" | "energetic";
      voiceSampleDataUrl?: string;
      voiceSampleName?: string;
      captionStyle?: "typing" | "pill" | "clean";
      captionAccentColor?: string;
      isDefault?: boolean;
    };

    if (
      !body.name?.trim() ||
      !body.targetAudience?.trim() ||
      !body.toneGuidelines?.trim()
    ) {
      return res.status(400).json({
        error: "Name, target audience, and tone guidelines are required.",
      });
    }

    const bannedWords = Array.isArray(body.bannedWords)
      ? body.bannedWords.map((w) => w.trim()).filter(Boolean)
      : String(body.bannedWords || "")
          .split(",")
          .map((w) => w.trim())
          .filter(Boolean);

    if (body.isDefault) {
      await BrandVoice.updateMany(scope, { $set: { isDefault: false } });
    }

    let cleanSample: string | undefined;
    try {
      cleanSample = sanitizeVoiceSampleDataUrl(body.voiceSampleDataUrl);
    } catch (sampleErr) {
      return res.status(400).json({
        error:
          sampleErr instanceof Error
            ? sampleErr.message
            : "Invalid voice sample audio.",
      });
    }

    const created = await BrandVoice.create({
      ...(collectionId ? { collectionId } : {}),
      name: body.name.trim(),
      pageHandle: body.pageHandle?.trim() || "",
      targetAudience: body.targetAudience.trim(),
      toneGuidelines: body.toneGuidelines.trim(),
      bannedWords,
      defaultLanguage: body.defaultLanguage || "English",
      defaultPlatform: body.defaultPlatform || "facebook",
      narratorVoice: body.narratorVoice?.trim() || "auto",
      narratorPitch:
        body.narratorPitch === "natural" || body.narratorPitch === "energetic"
          ? body.narratorPitch
          : "warm",
      voiceSampleDataUrl: cleanSample || "",
      voiceSampleName: body.voiceSampleName?.trim() || "",
      captionStyle:
        body.captionStyle === "pill" || body.captionStyle === "clean"
          ? body.captionStyle
          : "typing",
      captionAccentColor: sanitizeAccentColor(body.captionAccentColor) || "#fbbf24",
      isDefault: Boolean(body.isDefault),
    });

    return res.status(201).json({ voice: created.toObject() });
  })
);

voicesRouter.patch(
  "/:id",
  asyncHandler(async (req: ScopedRequest, res) => {
    const { id } = req.params;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const body = (req.body || {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};

    if (typeof body.name === "string" && body.name.trim()) {
      patch.name = body.name.trim();
    }
    if (typeof body.pageHandle === "string") {
      patch.pageHandle = body.pageHandle.trim();
    }
    if (typeof body.targetAudience === "string" && body.targetAudience.trim()) {
      patch.targetAudience = body.targetAudience.trim();
    }
    if (typeof body.toneGuidelines === "string" && body.toneGuidelines.trim()) {
      patch.toneGuidelines = body.toneGuidelines.trim();
    }
    if (Array.isArray(body.bannedWords)) {
      patch.bannedWords = body.bannedWords
        .map((w) => String(w).trim())
        .filter(Boolean);
    }
    if (typeof body.defaultLanguage === "string") {
      patch.defaultLanguage = body.defaultLanguage;
    }
    if (typeof body.defaultPlatform === "string") {
      patch.defaultPlatform = body.defaultPlatform;
    }
    if (typeof body.narratorVoice === "string") {
      patch.narratorVoice = body.narratorVoice.trim() || "auto";
    }
    if (
      body.narratorPitch === "warm" ||
      body.narratorPitch === "natural" ||
      body.narratorPitch === "energetic"
    ) {
      patch.narratorPitch = body.narratorPitch;
    }
    if ("voiceSampleDataUrl" in body) {
      try {
        const sanitized = sanitizeVoiceSampleDataUrl(body.voiceSampleDataUrl);
        if (sanitized !== undefined) patch.voiceSampleDataUrl = sanitized;
      } catch (sampleErr) {
        return res.status(400).json({
          error:
            sampleErr instanceof Error
              ? sampleErr.message
              : "Invalid voice sample audio.",
        });
      }
    }
    if (typeof body.voiceSampleName === "string") {
      patch.voiceSampleName = body.voiceSampleName.trim();
    }
    if (
      body.captionStyle === "typing" ||
      body.captionStyle === "pill" ||
      body.captionStyle === "clean"
    ) {
      patch.captionStyle = body.captionStyle;
    }
    const cleanAccent = sanitizeAccentColor(body.captionAccentColor);
    if (cleanAccent) {
      patch.captionAccentColor = cleanAccent;
    }
    if (typeof body.isDefault === "boolean") {
      patch.isDefault = body.isDefault;
      if (body.isDefault) {
        await BrandVoice.updateMany(
          { ...scope, _id: { $ne: id } },
          { isDefault: false }
        );
      }
    }

    const updated = await BrandVoice.findOneAndUpdate(
      { _id: id, ...scope },
      patch,
      { new: true }
    ).lean();

    if (!updated) {
      return res.status(404).json({ error: "Brand voice not found." });
    }

    return res.json({ voice: updated });
  })
);

voicesRouter.delete(
  "/:id",
  asyncHandler(async (req: ScopedRequest, res) => {
    const { id } = req.params;
    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const deleted = await BrandVoice.findOneAndDelete({
      _id: id,
      ...scope,
    }).lean();
    if (!deleted) {
      return res.status(404).json({ error: "Brand voice not found." });
    }

    await GeneratedPost.updateMany(
      { ...scope, brandVoiceId: deleted._id },
      { $set: { brandVoiceId: null } }
    ).catch(() => {});

    return res.json({ deleted: true, id });
  })
);
