import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { PublishTargetPlatform } from "../shared/constants";

export type CommentSentiment =
  | "positive"
  | "praise"
  | "question"
  | "lead"
  | "complaint"
  | "troll"
  | "spam"
  | "neutral";

export type CommentIntent =
  | "appreciation"
  | "buy_inquiry"
  | "collab_inquiry"
  | "support"
  | "feedback"
  | "debate"
  | "greeting"
  | "spam_promo"
  | "abuse"
  | "other";

export type CommentStatus =
  | "pending"
  | "replied"
  | "auto_replied"
  | "escalated"
  | "hidden"
  | "skipped"
  | "failed";

export type CommentSuggestedAction =
  | "reply"
  | "reply_and_like"
  | "hide"
  | "ignore"
  | "escalate";

export interface ICommentItem extends Document {
  collectionId: Types.ObjectId;
  platform: PublishTargetPlatform;
  postId?: Types.ObjectId | null;
  externalPostId: string;
  postCaptionPreview: string;
  postUrl: string;
  externalCommentId: string;
  parentExternalCommentId: string;
  authorName: string;
  authorId: string;
  authorAvatar: string;
  text: string;
  likeCount: number;
  commentedAt: Date;

  // AI & Rule Classification
  sentiment: CommentSentiment;
  intent: CommentIntent;
  priority: "high" | "medium" | "low";
  languageDetected: string;
  aiSuggestedReply: string;
  aiAlternateReplies: string[];
  aiSuggestedAction: CommentSuggestedAction;
  aiConfidence: number;
  aiReason: string;
  matchedRuleId?: string;
  matchedRuleName?: string;

  // Workflow & Execution State
  status: CommentStatus;
  replyModeUsed?: "auto" | "manual" | "rule" | null;
  finalReplyText: string;
  externalReplyId: string;
  repliedAt?: Date | null;
  likedByPage: boolean;
  isHidden: boolean;
  isStarred: boolean;
  internalNote: string;
  errorMessage: string;
  createdAt: Date;
  updatedAt: Date;
}

const CommentItemSchema = new Schema<ICommentItem>(
  {
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "AccountCollection",
      required: true,
      index: true,
    },
    platform: {
      type: String,
      enum: ["facebook", "instagram", "youtube"],
      required: true,
    },
    postId: {
      type: Schema.Types.ObjectId,
      ref: "GeneratedPost",
      default: null,
    },
    externalPostId: { type: String, default: "", trim: true },
    postCaptionPreview: { type: String, default: "" },
    postUrl: { type: String, default: "" },
    externalCommentId: { type: String, required: true, trim: true },
    parentExternalCommentId: { type: String, default: "", trim: true },
    authorName: { type: String, default: "Viewer", trim: true },
    authorId: { type: String, default: "", trim: true },
    authorAvatar: { type: String, default: "" },
    text: { type: String, required: true },
    likeCount: { type: Number, default: 0, min: 0 },
    commentedAt: { type: Date, default: Date.now },

    sentiment: {
      type: String,
      enum: [
        "positive",
        "praise",
        "question",
        "lead",
        "complaint",
        "troll",
        "spam",
        "neutral",
      ],
      default: "neutral",
    },
    intent: {
      type: String,
      enum: [
        "appreciation",
        "buy_inquiry",
        "collab_inquiry",
        "support",
        "feedback",
        "debate",
        "greeting",
        "spam_promo",
        "abuse",
        "other",
      ],
      default: "other",
    },
    priority: {
      type: String,
      enum: ["high", "medium", "low"],
      default: "medium",
    },
    languageDetected: { type: String, default: "English" },
    aiSuggestedReply: { type: String, default: "" },
    aiAlternateReplies: { type: [String], default: [] },
    aiSuggestedAction: {
      type: String,
      enum: ["reply", "reply_and_like", "hide", "ignore", "escalate"],
      default: "reply",
    },
    aiConfidence: { type: Number, default: 0, min: 0, max: 100 },
    aiReason: { type: String, default: "" },
    matchedRuleId: { type: String, default: "" },
    matchedRuleName: { type: String, default: "" },

    status: {
      type: String,
      enum: [
        "pending",
        "replied",
        "auto_replied",
        "escalated",
        "hidden",
        "skipped",
        "failed",
      ],
      default: "pending",
      index: true,
    },
    replyModeUsed: {
      type: String,
      enum: ["auto", "manual", "rule", null],
      default: null,
    },
    finalReplyText: { type: String, default: "" },
    externalReplyId: { type: String, default: "" },
    repliedAt: { type: Date, default: null },
    likedByPage: { type: Boolean, default: false },
    isHidden: { type: Boolean, default: false },
    isStarred: { type: Boolean, default: false },
    internalNote: { type: String, default: "" },
    errorMessage: { type: String, default: "" },
  },
  { timestamps: true }
);

CommentItemSchema.index(
  { collectionId: 1, platform: 1, externalCommentId: 1 },
  { unique: true }
);
CommentItemSchema.index({ collectionId: 1, status: 1, commentedAt: -1 });
CommentItemSchema.index({ collectionId: 1, platform: 1, commentedAt: -1 });

export const CommentItem: Model<ICommentItem> =
  mongoose.models.CommentItem ||
  mongoose.model<ICommentItem>("CommentItem", CommentItemSchema);
