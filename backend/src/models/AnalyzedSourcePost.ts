import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { WatchlistPlatform } from "../shared/constants";
import type { PipelineStatus } from "../shared/types";

export interface IAnalyzedSourcePost extends Document {
  collectionId?: Types.ObjectId | null;
  sourceId: Types.ObjectId;
  platform: WatchlistPlatform;
  externalPostId: string;
  originalUrl?: string;
  originalText: string;
  publishedAt?: Date;
  metrics: {
    likes: number;
    comments: number;
    shares: number;
    views: number;
  };
  agentAnalysis?: {
    isNoiseOrAd: boolean;
    worthinessScore: number;
    coreTopic: string;
    hookPatternUsed: string;
    emotionalTrigger: string;
    whyItPerformed: string;
    extractedKeywords: string[];
    recommendedAngle: string;
  };
  pipelineStatus: PipelineStatus;
  generatedPostId?: Types.ObjectId | null;
  rewriteCount: number;
  lastRewrittenAt?: Date | null;
  createdAt: Date;
}

const AnalyzedSourcePostSchema = new Schema<IAnalyzedSourcePost>(
  {
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "AccountCollection",
      default: null,
      index: true,
    },
    sourceId: {
      type: Schema.Types.ObjectId,
      ref: "TrackedSource",
      required: true,
    },
    platform: {
      type: String,
      enum: ["facebook", "instagram", "x", "linkedin", "youtube", "bluesky", "reddit", "rss"],
      required: true,
    },
    externalPostId: { type: String, required: true, trim: true },
    originalUrl: { type: String, default: "" },
    originalText: { type: String, required: true },
    publishedAt: { type: Date, default: Date.now },
    metrics: {
      likes: { type: Number, default: 0 },
      comments: { type: Number, default: 0 },
      shares: { type: Number, default: 0 },
      views: { type: Number, default: 0 },
    },
    agentAnalysis: {
      isNoiseOrAd: { type: Boolean, default: false },
      worthinessScore: { type: Number, default: 0, min: 0, max: 100 },
      coreTopic: { type: String, default: "" },
      hookPatternUsed: { type: String, default: "" },
      emotionalTrigger: { type: String, default: "" },
      whyItPerformed: { type: String, default: "" },
      extractedKeywords: { type: [String], default: [] },
      recommendedAngle: { type: String, default: "" },
    },
    pipelineStatus: {
      type: String,
      enum: ["fetched", "skipped_noise", "analyzed", "rewritten", "failed"],
      default: "fetched",
    },
    generatedPostId: {
      type: Schema.Types.ObjectId,
      ref: "GeneratedPost",
      default: null,
    },
    rewriteCount: { type: Number, default: 0, min: 0 },
    lastRewrittenAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Guarantees zero duplicate scraping/reprocessing per source
AnalyzedSourcePostSchema.index(
  { sourceId: 1, externalPostId: 1 },
  { unique: true }
);
AnalyzedSourcePostSchema.index({ collectionId: 1, pipelineStatus: 1, createdAt: -1 });
AnalyzedSourcePostSchema.index({ pipelineStatus: 1, createdAt: -1 });

export const AnalyzedSourcePost: Model<IAnalyzedSourcePost> =
  mongoose.models.AnalyzedSourcePost ||
  mongoose.model<IAnalyzedSourcePost>(
    "AnalyzedSourcePost",
    AnalyzedSourcePostSchema
  );
