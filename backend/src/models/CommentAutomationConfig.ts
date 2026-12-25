import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { PublishTargetPlatform } from "../shared/constants";

export type CommentAutomationMode = "off" | "manual_approve" | "auto";
export type CommentReplyLanguageMode =
  | "match_comment"
  | "Hindi"
  | "Hinglish"
  | "English";

export interface ICommentKeywordRule {
  id: string;
  name: string;
  keywords: string[];
  matchMode: "contains" | "exact";
  platforms: PublishTargetPlatform[];
  action: "reply" | "hide" | "skip" | "escalate";
  replyTemplate: string;
  enabled: boolean;
  hitsCount: number;
}

export interface ICommentQuickTemplate {
  id: string;
  title: string;
  category: string;
  text: string;
}

export interface ICommentAutomationConfig extends Document {
  collectionId: Types.ObjectId;
  mode: CommentAutomationMode;
  pollIntervalMinutes: number;
  isSyncing: boolean;
  lastSyncedAt?: Date | null;
  lastSyncSummary: string;
  nextSyncAt?: Date | null;

  enabledPlatforms: {
    facebook: boolean;
    instagram: boolean;
    youtube: boolean;
  };

  // AI Voice & Guardrails
  replyLanguageMode: CommentReplyLanguageMode;
  replyTone: string;
  customSystemPrompt: string;
  maxReplyLengthChars: number;
  includeEmojis: boolean;
  signature: string;
  minConfidenceForAuto: number;

  // Scenario Matrix
  autoReplyPositive: boolean;
  autoReplyQuestions: boolean;
  autoReplyLeads: boolean;
  autoReplyComplaints: boolean;
  autoLikePositive: boolean;
  autoHideSpam: boolean;
  autoIgnoreTrolls: boolean;
  autoHideTrolls: boolean;

  // Rate Limits & Quiet Hours
  maxAutoRepliesPerRun: number;
  maxRepliesPerHour: number;
  delaySecondsMin: number;
  delaySecondsMax: number;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;

  keywordRules: ICommentKeywordRule[];
  quickTemplates: ICommentQuickTemplate[];
  createdAt: Date;
  updatedAt: Date;
}

const CommentKeywordRuleSchema = new Schema<ICommentKeywordRule>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    keywords: { type: [String], default: [] },
    matchMode: {
      type: String,
      enum: ["contains", "exact"],
      default: "contains",
    },
    platforms: {
      type: [String],
      enum: ["facebook", "instagram", "youtube"],
      default: ["facebook", "instagram", "youtube"],
    },
    action: {
      type: String,
      enum: ["reply", "hide", "skip", "escalate"],
      default: "reply",
    },
    replyTemplate: { type: String, default: "" },
    enabled: { type: Boolean, default: true },
    hitsCount: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const CommentQuickTemplateSchema = new Schema<ICommentQuickTemplate>(
  {
    id: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, default: "General", trim: true },
    text: { type: String, required: true },
  },
  { _id: false }
);

export const DEFAULT_QUICK_TEMPLATES: ICommentQuickTemplate[] = [
  {
    id: "tpl-thanks",
    title: "Warm Thank You",
    category: "Appreciation",
    text: "Thank you so much for watching & supporting! Really means a lot. 🙌",
  },
  {
    id: "tpl-info",
    title: "Ask for DM / Details",
    category: "Lead",
    text: "Thanks for reaching out! Please send us a quick DM with your details and our team will help you right away. 💬",
  },
  {
    id: "tpl-support",
    title: "Complaint / Care Response",
    category: "Support",
    text: "Sorry for the trouble! We value your feedback — please share details in DM so we can look into this immediately. 🙏",
  },
  {
    id: "tpl-collab",
    title: "Collab / Business Inquiry",
    category: "Business",
    text: "Would love to explore a collaboration! Please DM us your brief or reach out via our page contact info. ✨",
  },
];

const CommentAutomationConfigSchema = new Schema<ICommentAutomationConfig>(
  {
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "AccountCollection",
      required: true,
      unique: true,
      index: true,
    },
    mode: {
      type: String,
      enum: ["off", "manual_approve", "auto"],
      default: "manual_approve",
    },
    pollIntervalMinutes: { type: Number, default: 10, min: 2, max: 1440 },
    isSyncing: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: null },
    lastSyncSummary: { type: String, default: "" },
    nextSyncAt: { type: Date, default: null },

    enabledPlatforms: {
      facebook: { type: Boolean, default: true },
      instagram: { type: Boolean, default: true },
      youtube: { type: Boolean, default: true },
    },

    replyLanguageMode: {
      type: String,
      enum: ["match_comment", "Hindi", "Hinglish", "English"],
      default: "match_comment",
    },
    replyTone: { type: String, default: "Warm & Friendly" },
    customSystemPrompt: { type: String, default: "" },
    maxReplyLengthChars: { type: Number, default: 280, min: 60, max: 800 },
    includeEmojis: { type: Boolean, default: true },
    signature: { type: String, default: "" },
    minConfidenceForAuto: { type: Number, default: 70, min: 40, max: 98 },

    autoReplyPositive: { type: Boolean, default: true },
    autoReplyQuestions: { type: Boolean, default: true },
    autoReplyLeads: { type: Boolean, default: true },
    autoReplyComplaints: { type: Boolean, default: false },
    autoLikePositive: { type: Boolean, default: true },
    autoHideSpam: { type: Boolean, default: true },
    autoIgnoreTrolls: { type: Boolean, default: true },
    autoHideTrolls: { type: Boolean, default: false },

    maxAutoRepliesPerRun: { type: Number, default: 10, min: 1, max: 50 },
    maxRepliesPerHour: { type: Number, default: 40, min: 5, max: 200 },
    delaySecondsMin: { type: Number, default: 2, min: 0, max: 30 },
    delaySecondsMax: { type: Number, default: 6, min: 1, max: 60 },
    quietHoursEnabled: { type: Boolean, default: false },
    quietHoursStart: { type: String, default: "23:00" },
    quietHoursEnd: { type: String, default: "07:00" },

    keywordRules: { type: [CommentKeywordRuleSchema], default: [] },
    quickTemplates: {
      type: [CommentQuickTemplateSchema],
      default: () => DEFAULT_QUICK_TEMPLATES,
    },
  },
  { timestamps: true }
);

export const CommentAutomationConfig: Model<ICommentAutomationConfig> =
  mongoose.models.CommentAutomationConfig ||
  mongoose.model<ICommentAutomationConfig>(
    "CommentAutomationConfig",
    CommentAutomationConfigSchema
  );
