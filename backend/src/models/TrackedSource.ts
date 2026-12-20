import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  PublishTargetPlatform,
  WatchlistPlatform,
} from "../shared/constants";

export interface ITrackedSource extends Document {
  collectionId?: Types.ObjectId | null;
  name: string;
  platform: WatchlistPlatform;
  profileUrl: string;
  handle: string;
  category: string;
  isActive: boolean;
  autoRewrite: boolean;
  autoPublish: boolean;
  publishPlatforms?: PublishTargetPlatform[];
  minWorthinessScore: number;
  checkIntervalHours: number;
  lastCheckedAt?: Date | null;
  lastStatus?: string;
  postsAnalyzedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const TrackedSourceSchema = new Schema<ITrackedSource>(
  {
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "AccountCollection",
      default: null,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    platform: {
      type: String,
      enum: ["facebook", "instagram", "x", "linkedin", "youtube", "bluesky", "reddit", "rss"],
      required: true,
    },
    profileUrl: { type: String, required: true, trim: true },
    handle: { type: String, required: true, trim: true },
    category: { type: String, default: "General", trim: true },
    isActive: { type: Boolean, default: true },
    autoRewrite: { type: Boolean, default: true },
    autoPublish: { type: Boolean, default: false },
    publishPlatforms: {
      type: [String],
      enum: ["facebook", "instagram", "youtube"],
      default: undefined,
    },
    minWorthinessScore: { type: Number, default: 70, min: 0, max: 100 },
    checkIntervalHours: { type: Number, default: 6, min: 1, max: 168 },
    lastCheckedAt: { type: Date, default: null },
    lastStatus: { type: String, default: "Pending first scan" },
    postsAnalyzedCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

TrackedSourceSchema.index({ collectionId: 1, isActive: 1, lastCheckedAt: 1 });
TrackedSourceSchema.index({ collectionId: 1, platform: 1, handle: 1 });
TrackedSourceSchema.index({ isActive: 1, lastCheckedAt: 1 });
TrackedSourceSchema.index({ platform: 1, handle: 1 });

export const TrackedSource: Model<ITrackedSource> =
  mongoose.models.TrackedSource ||
  mongoose.model<ITrackedSource>("TrackedSource", TrackedSourceSchema);
