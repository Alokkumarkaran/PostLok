import mongoose, { Schema, type Document, type Model } from "mongoose";
import type {
  ContentLanguage,
  PublishTargetPlatform,
  SocialPlatform,
} from "../shared/constants";

export interface ICollectionFacebookConfig {
  pageId: string;
  pageAccessToken: string;
}

export interface ICollectionInstagramConfig {
  accountId: string;
  accessToken: string;
}

export interface ICollectionYouTubeConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  privacyStatus: "public" | "unlisted" | "private";
  categoryId: string;
}

export interface IAccountCollection extends Document {
  name: string;
  slug: string;
  handle: string;
  description: string;
  color: string;
  isDefault: boolean;
  /**
   * Only true for the auto-bootstrapped default collection so existing single-account
   * `.env` credentials continue working seamlessly without leaking into new collections.
   */
  useEnvFallback: boolean;
  defaultLanguage: ContentLanguage;
  defaultPlatform: SocialPlatform;
  publishPlatforms: PublishTargetPlatform[];
  facebook: ICollectionFacebookConfig;
  instagram: ICollectionInstagramConfig;
  youtube: ICollectionYouTubeConfig;
  createdAt: Date;
  updatedAt: Date;
}

const AccountCollectionSchema = new Schema<IAccountCollection>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    handle: { type: String, default: "", trim: true },
    description: { type: String, default: "", trim: true },
    color: { type: String, default: "#6366f1", trim: true },
    isDefault: { type: Boolean, default: false, index: true },
    useEnvFallback: { type: Boolean, default: false },
    defaultLanguage: {
      type: String,
      enum: ["English", "Hinglish", "Hindi"],
      default: "Hindi",
    },
    defaultPlatform: {
      type: String,
      enum: ["facebook", "instagram", "youtube", "linkedin", "x"],
      default: "facebook",
    },
    publishPlatforms: {
      type: [String],
      enum: ["facebook", "instagram", "youtube"],
      default: ["facebook"],
    },
    facebook: {
      pageId: { type: String, default: "", trim: true },
      pageAccessToken: { type: String, default: "", trim: true },
    },
    instagram: {
      accountId: { type: String, default: "", trim: true },
      accessToken: { type: String, default: "", trim: true },
    },
    youtube: {
      clientId: { type: String, default: "", trim: true },
      clientSecret: { type: String, default: "", trim: true },
      refreshToken: { type: String, default: "", trim: true },
      privacyStatus: {
        type: String,
        enum: ["public", "unlisted", "private"],
        default: "public",
      },
      categoryId: { type: String, default: "22", trim: true },
    },
  },
  { timestamps: true }
);

AccountCollectionSchema.index({ isDefault: -1, createdAt: 1 });

export const AccountCollection: Model<IAccountCollection> =
  mongoose.models.AccountCollection ||
  mongoose.model<IAccountCollection>("AccountCollection", AccountCollectionSchema);
