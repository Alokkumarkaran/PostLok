import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  ContentLanguage,
  PublishTargetPlatform,
} from "../shared/constants";

export type LiveAutomationStage =
  | "idle"
  | "fetching"
  | "analyzing"
  | "rewriting"
  | "imaging"
  | "audio"
  | "publishing"
  | "completed"
  | "partial_error"
  | "failed";

export type AutomationScheduleMode = "interval" | "daily_times";
export type AutomationContentSourceMode = "watchlist" | "local_trends" | "hybrid";

export interface IAutomationConfig extends Document {
  key: string;
  collectionId?: Types.ObjectId | null;
  isEnabled: boolean;
  scheduleMode: AutomationScheduleMode;
  contentSourceMode: AutomationContentSourceMode;
  trendArea: string;
  trendLang: "en" | "hi";
  trendWindow: "1h" | "1d" | "7d";
  trendTopic: string;
  trendSubreddit: string;
  trendMinScore: number;
  trendFallbackToWatchlist: boolean;
  intervalMinutes: number;
  dailyTimes: string[];
  timezone: string;
  targetLanguage: ContentLanguage;
  targetTone: string;
  highInteractionMode: boolean;
  forceAutoPublish: boolean;
  publishPlatforms: PublishTargetPlatform[];
  autoGenerateReels: boolean;
  maxPostsPerRun: number;
  isRunning: boolean;
  stopRequested: boolean;
  liveStage: LiveAutomationStage;
  liveProgress: number;
  liveMessage: string;
  lastRunAt?: Date | null;
  nextRunAt?: Date | null;
  lastRunSummary?: string;
  updatedAt: Date;
  createdAt: Date;
}

const AutomationConfigSchema = new Schema<IAutomationConfig>(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "AccountCollection",
      default: null,
      index: true,
    },
    isEnabled: { type: Boolean, default: false },
    scheduleMode: {
      type: String,
      enum: ["interval", "daily_times"],
      default: "interval",
    },
    contentSourceMode: {
      type: String,
      enum: ["watchlist", "local_trends", "hybrid"],
      default: "watchlist",
    },
    trendArea: { type: String, default: "India", trim: true },
    trendLang: { type: String, enum: ["en", "hi"], default: "hi" },
    trendWindow: { type: String, enum: ["1h", "1d", "7d"], default: "1d" },
    trendTopic: { type: String, default: "", trim: true },
    trendSubreddit: { type: String, default: "", trim: true },
    trendMinScore: { type: Number, default: 60, min: 0, max: 100 },
    trendFallbackToWatchlist: { type: Boolean, default: true },
    intervalMinutes: { type: Number, default: 0, min: 0, max: 10080 },
    dailyTimes: { type: [String], default: [] },
    timezone: { type: String, default: "Asia/Kolkata", trim: true },
    targetLanguage: {
      type: String,
      enum: ["English", "Hinglish", "Hindi"],
      default: "Hindi",
    },
    targetTone: { type: String, default: "Sharp & Conversational" },
    highInteractionMode: { type: Boolean, default: true },
    forceAutoPublish: { type: Boolean, default: true },
    publishPlatforms: {
      type: [String],
      enum: ["facebook", "instagram", "youtube"],
      default: ["facebook"],
    },
    autoGenerateReels: { type: Boolean, default: true },
    maxPostsPerRun: { type: Number, default: 2, min: 1, max: 10 },
    isRunning: { type: Boolean, default: false },
    stopRequested: { type: Boolean, default: false },
    liveStage: {
      type: String,
      enum: [
        "idle",
        "fetching",
        "analyzing",
        "rewriting",
        "imaging",
        "audio",
        "publishing",
        "completed",
        "partial_error",
        "failed",
      ],
      default: "idle",
    },
    liveProgress: { type: Number, default: 0, min: 0, max: 100 },
    liveMessage: { type: String, default: "" },
    lastRunAt: { type: Date, default: null },
    nextRunAt: { type: Date, default: null },
    lastRunSummary: { type: String, default: "" },
  },
  { timestamps: true }
);

export const AutomationConfig: Model<IAutomationConfig> =
  mongoose.models.AutomationConfig ||
  mongoose.model<IAutomationConfig>("AutomationConfig", AutomationConfigSchema);
