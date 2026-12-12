import { Router } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { BrandVoice } from "../models/BrandVoice";
import { asyncHandler } from "../utils/apiHelpers";

export const voicesRouter = Router();

voicesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    if (!isMongoConfigured()) {
      return res.json({ voices: [], dbConfigured: false });
    }
    await connectToDatabase();
    const voices = await BrandVoice.find({})
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
    return res.json({ voices, dbConfigured: true });
  })
);

voicesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    await connectToDatabase();
    const body = (req.body || {}) as {
      name: string;
      pageHandle?: string;
      targetAudience: string;
      toneGuidelines: string;
      bannedWords?: string[] | string;
      defaultLanguage?: "English" | "Hinglish" | "Hindi";
      defaultPlatform?: "facebook" | "instagram" | "linkedin" | "x";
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
      await BrandVoice.updateMany({}, { $set: { isDefault: false } });
    }

    const created = await BrandVoice.create({
      name: body.name.trim(),
      pageHandle: body.pageHandle?.trim() || "",
      targetAudience: body.targetAudience.trim(),
      toneGuidelines: body.toneGuidelines.trim(),
      bannedWords,
      defaultLanguage: body.defaultLanguage || "English",
      defaultPlatform: body.defaultPlatform || "facebook",
      isDefault: Boolean(body.isDefault),
    });

    return res.status(201).json({ voice: created.toObject() });
  })
);

voicesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await connectToDatabase();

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
    if (typeof body.isDefault === "boolean") {
      patch.isDefault = body.isDefault;
      if (body.isDefault) {
        await BrandVoice.updateMany({ _id: { $ne: id } }, { isDefault: false });
      }
    }

    const updated = await BrandVoice.findByIdAndUpdate(id, patch, {
      new: true,
    }).lean();

    if (!updated) {
      return res.status(404).json({ error: "Brand voice not found." });
    }

    return res.json({ voice: updated });
  })
);

voicesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await connectToDatabase();

    const deleted = await BrandVoice.findByIdAndDelete(id).lean();
    if (!deleted) {
      return res.status(404).json({ error: "Brand voice not found." });
    }

    return res.json({ deleted: true, id });
  })
);
