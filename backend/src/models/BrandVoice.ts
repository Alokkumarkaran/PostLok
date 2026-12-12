import mongoose, { Schema, type Document, type Model } from "mongoose";
import type { ContentLanguage, SocialPlatform } from "../shared/constants";

export interface IBrandVoice extends Document {
  name: string;
  pageHandle: string;
  targetAudience: string;
  toneGuidelines: string;
  bannedWords: string[];
  defaultLanguage: ContentLanguage;
  defaultPlatform: SocialPlatform;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const BrandVoiceSchema = new Schema<IBrandVoice>(
  {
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
      enum: ["facebook", "instagram", "linkedin", "x"],
      default: "facebook",
    },
    isDefault: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

BrandVoiceSchema.index({ name: 1 });

export const BrandVoice: Model<IBrandVoice> =
  mongoose.models.BrandVoice ||
  mongoose.model<IBrandVoice>("BrandVoice", BrandVoiceSchema);
