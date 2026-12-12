import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface IAgentRunLogEntry {
  timestamp: Date;
  level: "info" | "warn" | "error";
  message: string;
}

export interface IAgentRunLog extends Document {
  triggerType: "manual" | "cron";
  status: "running" | "completed" | "partial_error" | "failed";
  sourcesScanned: number;
  newPostsFound: number;
  postsSkippedNoise: number;
  postsGenerated: number;
  postsAutoPublished: number;
  logs: IAgentRunLogEntry[];
  startedAt: Date;
  completedAt?: Date | null;
}

const AgentRunLogSchema = new Schema<IAgentRunLog>({
  triggerType: {
    type: String,
    enum: ["manual", "cron"],
    default: "manual",
  },
  status: {
    type: String,
    enum: ["running", "completed", "partial_error", "failed"],
    default: "running",
  },
  sourcesScanned: { type: Number, default: 0 },
  newPostsFound: { type: Number, default: 0 },
  postsSkippedNoise: { type: Number, default: 0 },
  postsGenerated: { type: Number, default: 0 },
  postsAutoPublished: { type: Number, default: 0 },
  logs: [
    {
      timestamp: { type: Date, default: Date.now },
      level: { type: String, enum: ["info", "warn", "error"], default: "info" },
      message: { type: String, required: true },
    },
  ],
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date, default: null },
});

AgentRunLogSchema.index({ startedAt: -1 });

export const AgentRunLog: Model<IAgentRunLog> =
  mongoose.models.AgentRunLog ||
  mongoose.model<IAgentRunLog>("AgentRunLog", AgentRunLogSchema);
