import type {
  AspectRatio,
  CaptionStyle,
  ContentLanguage,
  ImageModelId,
  ImageStyle,
  LengthPreset,
  NarratorPitchPreset,
  PublishTargetPlatform,
  SocialPlatform,
  VideoDurationSec,
  VideoMotionStyle,
  WatchlistPlatform,
} from "./constants";

export interface VideoSceneDTO {
  sceneNumber: number;
  imagePrompt: string;
  motionCue: string;
  caption: string;
  highlightWord?: string;
  voiceoverLine?: string;
  imageUrl?: string;
  videoClipUrl?: string;
  videoClipProvider?: string;
  audioDataUrl?: string;
  durationSec?: number;
}

export interface VideoPlanDTO {
  videoPrompt: string;
  videoMotionStyle: VideoMotionStyle;
  videoHookOverlay: string;
  videoCaptions: string[];
  videoAccentColor: string;
  videoDurationSec: VideoDurationSec | number;
  narrationScript?: string;
  audioMood?: string;
  videoScenes: VideoSceneDTO[];
}

export type PostOrigin = "manual" | "agent";
export type PostStatus = "draft" | "ready" | "scheduled" | "posted" | "rejected";
export type PipelineStatus =
  | "fetched"
  | "skipped_noise"
  | "analyzed"
  | "rewritten"
  | "failed";

export interface PostAnalyticsDTO {
  hookScore: number;
  humanFeelScore: number;
  estimatedDwellSeconds: number;
  readabilityGrade: string;
  whyItWorks: string;
}

export interface BrandVoiceDTO {
  _id: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface TrackedSourceDTO {
  _id: string;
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
  lastCheckedAt?: string | null;
  lastStatus?: string;
  postsAnalyzedCount: number;
  createdAt: string;
}

export interface AgentAnalysisDTO {
  isNoiseOrAd: boolean;
  worthinessScore: number;
  coreTopic: string;
  hookPatternUsed: string;
  emotionalTrigger: string;
  whyItPerformed: string;
  extractedKeywords: string[];
  recommendedAngle: string;
}

export interface AnalyzedSourcePostDTO {
  _id: string;
  sourceId: string | { _id: string; name: string; platform: WatchlistPlatform; handle: string };
  platform: WatchlistPlatform;
  externalPostId: string;
  originalUrl?: string;
  originalText: string;
  publishedAt?: string;
  metrics: {
    likes: number;
    comments: number;
    shares: number;
    views: number;
  };
  agentAnalysis?: AgentAnalysisDTO;
  pipelineStatus: PipelineStatus;
  generatedPostId?: string | null;
  createdAt: string;
}

export interface GeneratedPostDTO {
  _id: string;
  origin: PostOrigin;
  sourcePostId?: string | AnalyzedSourcePostDTO | null;
  brandVoiceId?: string | null;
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
  imageModelUsed: ImageModelId | string;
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
  analytics: PostAnalyticsDTO;
  status: PostStatus;
  scheduledFor?: string | null;
  publishedPlatformPostId?: string | null;
  publishResults?: Partial<Record<PublishTargetPlatform, PlatformPublishEntry>>;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformPublishEntry {
  status: "posted" | "scheduled" | "failed";
  platformPostId?: string;
  postUrl?: string;
  publishedAt?: string;
  error?: string;
}

export interface PlatformPublishOutcome {
  platform: PublishTargetPlatform;
  ok: boolean;
  status?: "posted" | "scheduled";
  platformPostId?: string;
  postUrl?: string;
  error?: string;
}

export interface AgentRunLogDTO {
  _id: string;
  triggerType: "manual" | "cron";
  status: "running" | "completed" | "partial_error" | "failed";
  sourcesScanned: number;
  newPostsFound: number;
  postsSkippedNoise: number;
  postsGenerated: number;
  postsAutoPublished: number;
  logs: Array<{
    timestamp: string;
    level: "info" | "warn" | "error";
    message: string;
  }>;
  startedAt: string;
  completedAt?: string | null;
}

export interface StudioGenerateInput {
  mode: "idea" | "repurpose" | "url";
  inputRaw: string;
  postUrl?: string;
  platform: SocialPlatform;
  language: ContentLanguage;
  tone: string;
  length: LengthPreset;
  framework: string;
  brandVoiceId?: string;
  customKeywords?: string[];
  generateImage: boolean;
  autoGenerateVideo?: boolean;
  imageStyle: ImageStyle;
  aspectRatio: AspectRatio;
  imageModel: ImageModelId;
}

export interface ExtractedUrlPostDTO {
  platform: WatchlistPlatform;
  url: string;
  authorName?: string;
  title?: string;
  text: string;
  provider: string;
  metrics: {
    likes: number;
    comments: number;
    shares: number;
    views: number;
  };
  analysis?: AgentAnalysisDTO;
}

export type RefineAction =
  | "swap_hook"
  | "spicier_hook"
  | "simpler_words"
  | "more_emotion"
  | "shorten_30";

export interface IntegrationHealth {
  mongodb: {
    configured: boolean;
    connected: boolean;
    message: string;
  };
  gemini: {
    configured: boolean;
    message: string;
    models: {
      triage: string;
      writerPrimary: string;
      writerFallback: string;
      imageDefault: string;
    };
  };
  cloudflareImage: {
    configured: boolean;
    message: string;
  };
  scraper: {
    scrapeCreatorsConfigured: boolean;
    apifyConfigured: boolean;
    mode: "scrapecreators" | "apify" | "demo-fallback";
    message: string;
  };
  facebook: {
    configured: boolean;
    pageIdPresent: boolean;
    tokenPresent: boolean;
    graphVersion: string;
    message: string;
    liveVerification?: {
      ok: boolean;
      tokenType: "page" | "user" | "unknown";
      pageId: string;
      pageName?: string;
      grantedPermissions: string[];
      missingPermissions: string[];
      pageTasks: string[];
      message: string;
    };
  };
  instagram?: {
    configured: boolean;
    accountIdPresent: boolean;
    viaLinkedFacebookPage: boolean;
    mediaPublicUrlReady: boolean;
    message: string;
    liveVerification?: {
      ok: boolean;
      igAccountId?: string;
      username?: string;
      name?: string;
      message: string;
    };
  };
  youtube?: {
    configured: boolean;
    clientIdPresent: boolean;
    clientSecretPresent: boolean;
    refreshTokenPresent: boolean;
    privacyStatus: "public" | "unlisted" | "private";
    message: string;
    liveVerification?: {
      ok: boolean;
      channelId?: string;
      channelTitle?: string;
      message: string;
    };
  };
  cron: {
    configured: boolean;
    message: string;
  };
}

export interface AuthUserDTO {
  id: string;
  name: string;
  email: string;
  role: "admin" | "creator";
  avatarInitials: string;
  lastLoginAt?: string;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  user: AuthUserDTO | null;
}

export interface CollectionPlatformStatusDTO {
  facebook: {
    configured: boolean;
    source: "collection" | "env" | "none";
    pageId: string;
    hasToken: boolean;
    tokenMasked: string;
  };
  instagram: {
    configured: boolean;
    source: "collection" | "env" | "linked" | "none";
    accountId: string;
    hasToken: boolean;
    tokenMasked: string;
    viaLinkedFacebookPage: boolean;
    mediaPublicUrlReady: boolean;
  };
  youtube: {
    configured: boolean;
    source: "collection" | "env" | "none";
    hasClientId: boolean;
    clientIdMasked: string;
    hasClientSecret: boolean;
    hasRefreshToken: boolean;
    privacyStatus: "public" | "unlisted" | "private";
    categoryId: string;
  };
}

export interface CollectionStatsDTO {
  totalPosts: number;
  readyPosts: number;
  publishedPosts: number;
  scheduledPosts: number;
  sourcesCount: number;
  activeSourcesCount: number;
  voicesCount: number;
  autoPilotEnabled: boolean;
  autoPilotRunning: boolean;
  autoPilotIntervalMinutes: number;
  lastRunAt?: string | null;
}

export interface AccountCollectionDTO {
  _id: string;
  name: string;
  slug: string;
  handle: string;
  description: string;
  color: string;
  isDefault: boolean;
  useEnvFallback: boolean;
  defaultLanguage: ContentLanguage;
  defaultPlatform: SocialPlatform;
  publishPlatforms: PublishTargetPlatform[];
  platforms: CollectionPlatformStatusDTO;
  encryptedAtRest?: boolean;
  stats: CollectionStatsDTO;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionVerifyResultDTO {
  facebook: {
    configured: boolean;
    ok: boolean;
    pageId?: string;
    pageName?: string;
    tokenType?: "page" | "user" | "unknown";
    message: string;
  };
  instagram: {
    configured: boolean;
    ok: boolean;
    igAccountId?: string;
    username?: string;
    name?: string;
    message: string;
  };
  youtube: {
    configured: boolean;
    ok: boolean;
    channelId?: string;
    channelTitle?: string;
    message: string;
  };
}

export type LocalTrendOriginType =
  | "google-search"
  | "google-geo"
  | "reddit"
  | "google-trends";

export interface LocalTrendItemDTO {
  id: string;
  headline: string;
  source: string;
  publishedAt: string;
  url: string;
  originType: LocalTrendOriginType;
  approxTraffic?: string;
}

export interface LocalTrendsResponseDTO {
  area: string;
  lang: "en" | "hi";
  window: "1h" | "1d" | "7d";
  topic?: string;
  subreddit?: string;
  cached: boolean;
  fetchedAt: string;
  warnings: string[];
  items: LocalTrendItemDTO[];
}

export interface IndiaTrendNewsItemDTO {
  title: string;
  url: string;
  source: string;
  snippet?: string;
}

export interface IndiaTrendItemDTO {
  id: string;
  keyword: string;
  approxTraffic: string;
  publishedAt: string;
  link: string;
  picture?: string;
  newsItems: IndiaTrendNewsItemDTO[];
}

export interface IndiaTrendsResponseDTO {
  cached: boolean;
  fetchedAt: string;
  warnings: string[];
  items: IndiaTrendItemDTO[];
}

export interface AiTrendPickDTO {
  rank: number;
  trendId?: string;
  headline: string;
  source?: string;
  url?: string;
  viralScore: number;
  hook: string;
  shortCaption: string;
  videoAngle: string;
  whyNow: string;
}

export interface AiTrendPickResponseDTO {
  picks: AiTrendPickDTO[];
  modelUsed: string;
}
