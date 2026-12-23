import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  CaptionStyle,
  ContentLanguage,
  NarratorPitchPreset,
  SocialPlatform,
} from "../shared/constants";

export interface IBrandVoice extends Document {
  collectionId?: Types.ObjectId | null;
  name: string;
  pageHandle: string;
  targetAudience: string;
  toneGuidelines: string;
  bannedWords: string[];
  defaultLanguage: ContentLanguage;
  defaultPlatform: SocialPlatform;
  narratorVoice?: string;
  narratorPitch?: NarratorPitchPreset;
  voiceSampleDataUrl?: string;
  voiceSampleName?: string;
  captionStyle?: CaptionStyle;
  captionAccentColor?: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const BrandVoiceSchema = new Schema<IBrandVoice>(
  {
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "AccountCollection",
      default: null,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    pageHandle: { type: String, default: "", trim: true },
    targetAudience: { type: String, required: true, trim: true },
    toneGuidelines: { type: String, required: true, trim: true },
    bannedWords: { type: [String], default: [] },
    defaultLanguage: {
      type: String,
      enum: ["English", "Hinglish", "Hindi"],
      default: "English",
    },
    defaultPlatform: {
      type: String,
      enum: ["facebook", "instagram", "youtube", "linkedin", "x"],
      default: "facebook",
    },
    narratorVoice: { type: String, default: "auto", trim: true },
    narratorPitch: {
      type: String,
      enum: ["warm", "natural", "energetic"],
      default: "warm",
    },
    voiceSampleDataUrl: { type: String, default: "" },
    voiceSampleName: { type: String, default: "", trim: true },
    captionStyle: {
      type: String,
      enum: ["typing", "pill", "clean"],
      default: "typing",
    },
    captionAccentColor: { type: String, default: "#fbbf24", trim: true },
    isDefault: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

BrandVoiceSchema.index({ collectionId: 1, isDefault: -1, createdAt: -1 });
BrandVoiceSchema.index({ name: 1 });

export const BrandVoice: Model<IBrandVoice> =
  mongoose.models.BrandVoice ||
  mongoose.model<IBrandVoice>("BrandVoice", BrandVoiceSchema);
