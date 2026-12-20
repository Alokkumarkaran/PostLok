import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  AspectRatio,
  ContentLanguage,
  ImageStyle,
  PublishTargetPlatform,
  SocialPlatform,
  VideoMotionStyle,
} from "../shared/constants";
import type {
  PlatformPublishEntry,
  PostOrigin,
  PostStatus,
  VideoSceneDTO,
} from "../shared/types";

export interface IGeneratedPost extends Document {
  collectionId?: Types.ObjectId | null;
  origin: PostOrigin;
  sourcePostId?: Types.ObjectId | null;
  brandVoiceId?: Types.ObjectId | null;
  inputRaw: string;
  platform: SocialPlatform;
  language: ContentLanguage;
  tone: string;
  frameworkUsed: string;
  openingPattern: string;
  hookLine: string;
  postBody: string;
  engagementCta: string;
  hashtags: string[];
  keywordsUsed: string[];
  alternateHooks: string[];
  imagePrompt: string;
  imageUrl?: string;
  imageStyle: ImageStyle;
  aspectRatio: AspectRatio;
  imageModelUsed: string;
  videoPrompt?: string;
  videoMotionStyle?: VideoMotionStyle;
  videoHookOverlay?: string;
  videoCaptions?: string[];
  videoAccentColor?: string;
  videoDurationSec?: number;
  videoUrl?: string;
  narrationScript?: string;
  audioMood?: string;
  videoScenes?: VideoSceneDTO[];
  youtubeTitle?: string;
  youtubeDescription?: string;
  youtubeTags?: string[];
  instagramHashtags?: string[];
  analytics: {
    hookScore: number;
    humanFeelScore: number;
    estimatedDwellSeconds: number;
    readabilityGrade: string;
    whyItWorks: string;
  };
  status: PostStatus;
  scheduledFor?: Date | null;
  publishedPlatformPostId?: string | null;
  publishResults?: Partial<Record<PublishTargetPlatform, PlatformPublishEntry>>;
  isFavorite: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const GeneratedPostSchema = new Schema<IGeneratedPost>(
  {
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "AccountCollection",
      default: null,
      index: true,
    },
    origin: {
      type: String,
      enum: ["manual", "agent"],
      default: "manual",
    },
    sourcePostId: {
      type: Schema.Types.ObjectId,
      ref: "AnalyzedSourcePost",
      default: null,
    },
    brandVoiceId: {
      type: Schema.Types.ObjectId,
      ref: "BrandVoice",
      default: null,
    },
    inputRaw: { type: String, required: true },
    platform: {
      type: String,
      enum: ["facebook", "instagram", "youtube", "linkedin", "x"],
      default: "facebook",
    },
    language: {
      type: String,
      enum: ["English", "Hinglish", "Hindi"],
      default: "English",
    },
    tone: { type: String, default: "Sharp & Conversational" },
    frameworkUsed: { type: String, required: true },
    openingPattern: { type: String, required: true },
    hookLine: { type: String, required: true },
    postBody: { type: String, required: true },
    engagementCta: { type: String, required: true },
    hashtags: { type: [String], default: [] },
    keywordsUsed: { type: [String], default: [] },
    alternateHooks: { type: [String], default: [] },
    imagePrompt: { type: String, default: "" },
    imageUrl: { type: String, default: "" },
    imageStyle: {
      type: String,
      enum: [
        "Editorial Photography",
        "Bold Minimalist Quote Card",
        "Clean Visual Metaphor / Infographic",
        "Cinematic Storytelling",
        "Modern Flat Illustration",
      ],
      default: "Editorial Photography",
    },
    aspectRatio: {
      type: String,
      enum: ["4:5", "1:1", "16:9", "9:16"],
      default: "4:5",
    },
    imageModelUsed: { type: String, default: "cloudflare-flux-schnell" },
    videoPrompt: { type: String, default: "" },
    videoMotionStyle: {
      type: String,
      enum: [
        "Ken Burns Cinematic Zoom",
        "Parallax Pan + Glow",
        "Story Reel Reveal",
        "Minimalist Pulse",
      ],
      default: "Ken Burns Cinematic Zoom",
    },
    videoHookOverlay: { type: String, default: "" },
    videoCaptions: { type: [String], default: [] },
    videoAccentColor: { type: String, default: "#6366f1" },
    videoDurationSec: { type: Number, default: 15 },
    videoUrl: { type: String, default: "" },
    narrationScript: { type: String, default: "" },
    audioMood: { type: String, default: "Warm Storytelling" },
    videoScenes: {
      type: [
        {
          sceneNumber: { type: Number, required: true },
          imagePrompt: { type: String, default: "" },
          motionCue: { type: String, default: "" },
          caption: { type: String, default: "" },
          highlightWord: { type: String, default: "" },
          voiceoverLine: { type: String, default: "" },
          imageUrl: { type: String, default: "" },
          durationSec: { type: Number, default: 3 },
        },
      ],
      default: [],
    },
    youtubeTitle: { type: String, default: "" },
    youtubeDescription: { type: String, default: "" },
    youtubeTags: { type: [String], default: [] },
    instagramHashtags: { type: [String], default: [] },
    analytics: {
      hookScore: { type: Number, default: 85 },
      humanFeelScore: { type: Number, default: 92 },
      estimatedDwellSeconds: { type: Number, default: 28 },
      readabilityGrade: { type: String, default: "Grade 7 · Ideal" },
      whyItWorks: { type: String, default: "" },
    },
    status: {
      type: String,
      enum: ["draft", "ready", "scheduled", "posted", "rejected"],
      default: "draft",
    },
    scheduledFor: { type: Date, default: null },
    publishedPlatformPostId: { type: String, default: null },
    publishResults: { type: Schema.Types.Mixed, default: {} },
    isFavorite: { type: Boolean, default: false },
  },
  { timestamps: true }
);

GeneratedPostSchema.index({ collectionId: 1, createdAt: -1 });
GeneratedPostSchema.index({ collectionId: 1, origin: 1, status: 1, platform: 1, createdAt: -1 });
GeneratedPostSchema.index({ createdAt: -1 });
GeneratedPostSchema.index({ origin: 1, status: 1, platform: 1, createdAt: -1 });
GeneratedPostSchema.index({ isFavorite: 1, createdAt: -1 });

export const GeneratedPost: Model<IGeneratedPost> =
  mongoose.models.GeneratedPost ||
  mongoose.model<IGeneratedPost>("GeneratedPost", GeneratedPostSchema);
