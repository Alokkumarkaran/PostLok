export const AI_MODELS = {
  triage: "gemini-3.5-flash-lite",
  triageStable: "gemini-2.5-flash-lite",
  writerPrimary: "gemini-4-hydrogen",
  writerFallback: "gemini-3.8-flash",
  writerStable: "gemini-2.5-flash",
  imageDefault: "cloudflare-flux-schnell",
  imageNanoBanana: "gemini-nano-banana-2.1",
  imageStudio: "gemini-3-pro-image",
  imageFast: "gemini-3.1-flash-lite-image",
} as const;

export type ImageModelId =
  | typeof AI_MODELS.imageDefault
  | typeof AI_MODELS.imageNanoBanana
  | typeof AI_MODELS.imageStudio
  | typeof AI_MODELS.imageFast;

export const IMAGE_MODEL_OPTIONS: Array<{
  id: ImageModelId;
  label: string;
  badge: string;
  description: string;
}> = [
  {
    id: AI_MODELS.imageDefault,
    label: "Cloudflare FLUX.1",
    badge: "Default",
    description: "Fast, free FLUX.1 Schnell visuals via your Cloudflare Worker",
  },
  {
    id: AI_MODELS.imageNanoBanana,
    label: "Nano Banana 2.1",
    badge: "Gemini",
    description: "Balanced visual quality & social feed scroll-stop",
  },
  {
    id: AI_MODELS.imageStudio,
    label: "Gemini 3 Pro Image",
    badge: "Studio 4K",
    description: "Studio typography, crisp text & 4K editorial fidelity",
  },
  {
    id: AI_MODELS.imageFast,
    label: "3.1 Flash Lite Image",
    badge: "Gemini Fast",
    description: "Rapid concept iteration and high-speed rendering",
  },
];

export const STRUCTURAL_FRAMEWORKS = [
  {
    id: "pattern-interrupt",
    name: "Pattern Interrupt / Contrarian Truth",
    description: "Opens with a calm, sharp contradiction of conventional wisdom.",
    openingRule: "Start with a short, unexpected truth that breaks scroll inertia.",
  },
  {
    id: "micro-story",
    name: "Micro-Story / Relatable Everyday Moment",
    description: "Anchors a bigger lesson inside a specific 10-second human scene.",
    openingRule: "Start in the middle of a relatable everyday moment with sensory detail.",
  },
  {
    id: "curiosity-gap",
    name: "Curiosity Gap / Open Loop",
    description: "Engineered for the 125-char Facebook 'See more' tap.",
    openingRule: "Leave a concrete unanswered tension in the first 120 characters.",
  },
  {
    id: "myth-vs-reality",
    name: "Myth vs. Reality",
    description: "Contrasts what most people assume with what actually happens.",
    openingRule: "Name the common belief immediately, then pivot sharply to reality.",
  },
  {
    id: "unspoken-observation",
    name: "Unspoken Observation",
    description: "Voices a quiet truth people feel but rarely articulate.",
    openingRule: "Begin with an honest observation like 'Nobody talks about this, but...'",
  },
  {
    id: "direct-debate",
    name: "Direct Debate / Respectful Poke Question",
    description: "Invites thoughtful disagreement and high-signal comments.",
    openingRule: "Pose a sharp, specific either/or tension that invites readers to pick a side.",
  },
  {
    id: "three-step-breakdown",
    name: "Simple 3-Step Practical Breakdown",
    description: "Delivers immediate actionable clarity without corporate fluff.",
    openingRule: "Promise 3 plain-English shifts without buzzwords or bullet emoji spam.",
  },
  {
    id: "surprising-insight",
    name: "Surprising Insight + Human Takeaway",
    description: "Pairs one unexpected fact or shift with grounded human meaning.",
    openingRule: "Lead with one concrete surprising shift, then make it personal.",
  },
] as const;

export const AI_SLOP_BLACKLIST = [
  "in today's fast-paced world",
  "in todays fast-paced world",
  "dive deep",
  "deep dive",
  "delve",
  "delve into",
  "game-changer",
  "game changer",
  "unlock the power",
  "revolutionize",
  "testament to",
  "tapestry",
  "elevate",
  "crucial",
  "it's not just",
  "its not just",
  "ever-evolving landscape",
  "leverage",
  "synergy",
  "paradigm shift",
  "like, comment, and share",
  "like comment and share",
] as const;

export const PLATFORMS = ["facebook", "instagram", "youtube", "linkedin", "x"] as const;
export type SocialPlatform = (typeof PLATFORMS)[number];

export const PUBLISH_PLATFORMS = ["facebook", "instagram", "youtube"] as const;
export type PublishTargetPlatform = (typeof PUBLISH_PLATFORMS)[number];

export const WATCHLIST_PLATFORMS = [
  "facebook",
  "instagram",
  "x",
  "linkedin",
  "youtube",
  "bluesky",
  "reddit",
  "rss",
] as const;
export type WatchlistPlatform = (typeof WATCHLIST_PLATFORMS)[number];

export const LANGUAGES = ["English", "Hinglish", "Hindi"] as const;
export type ContentLanguage = (typeof LANGUAGES)[number];

export const TONES = [
  "Sharp & Conversational",
  "Warm Storyteller",
  "Bold Contrarian",
  "Calm Authority",
  "Witty & Relatable",
  "Empathetic Mentor",
] as const;

export const LENGTH_PRESETS = [
  { id: "short", label: "Short Punch", words: "65-100 words" },
  { id: "medium", label: "Dwell Sweet-Spot", words: "115-175 words" },
  { id: "long", label: "Deep Story", words: "190-260 words" },
] as const;
export type LengthPreset = (typeof LENGTH_PRESETS)[number]["id"];

export const IMAGE_STYLES = [
  "Editorial Photography",
  "Bold Minimalist Quote Card",
  "Clean Visual Metaphor / Infographic",
  "Cinematic Storytelling",
  "Modern Flat Illustration",
] as const;
export type ImageStyle = (typeof IMAGE_STYLES)[number];

export const ASPECT_RATIOS = ["4:5", "1:1", "16:9", "9:16"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export const VIDEO_MOTION_STYLES = [
  "Ken Burns Cinematic Zoom",
  "Parallax Pan + Glow",
  "Story Reel Reveal",
  "Minimalist Pulse",
] as const;
export type VideoMotionStyle = (typeof VIDEO_MOTION_STYLES)[number];

export const CAPTION_STYLES = [
  { id: "typing", label: "Kinetic Multi-Color Pop (Pro)" },
  { id: "pill", label: "Dynamic Multi-Color Flow" },
  { id: "clean", label: "Minimalist Dual-Tone Glow" },
] as const;
export type CaptionStyle = (typeof CAPTION_STYLES)[number]["id"];

export const VIDEO_DURATIONS = [10, 12, 15, 18] as const;
export type VideoDurationSec = (typeof VIDEO_DURATIONS)[number];

export const MIN_VIDEO_SCENE_COUNT = 5;
export const DEFAULT_VIDEO_SCENE_COUNT = 5;
export const MAX_VIDEO_SCENE_COUNT = 9;

export const FACEBOOK_FOLD_CHAR_LIMIT = 125;

export const NARRATOR_VOICE_OPTIONS = [
  { id: "auto", label: "Auto (Bold Male Human Flow)" },
  { id: "hi-IN-MadhurNeural", label: "Hindi · Madhur (Bold Male · Deep Flow)" },
  { id: "en-IN-PrabhatNeural", label: "Indian English / Hinglish · Prabhat (Bold Male)" },
  { id: "en-US-AndrewMultilingualNeural", label: "Multilingual · Andrew (Natural Male Creator)" },
  { id: "en-US-BrianMultilingualNeural", label: "Multilingual · Brian (Deep Authority Male)" },
  { id: "hi-IN-SwaraNeural", label: "Hindi · Swara (Lively Female)" },
  { id: "en-IN-NeerjaNeural", label: "Indian English · Neerja (Warm Female)" },
  { id: "en-US-EmmaMultilingualNeural", label: "Multilingual · Emma (Expressive Female)" },
  { id: "en-US-AvaMultilingualNeural", label: "Multilingual · Ava (Warm Female)" },
] as const;

export const NARRATOR_PITCH_PRESETS = [
  { id: "warm", label: "Bold Male Deep Flow (-3Hz · Smooth)" },
  { id: "natural", label: "Natural Crisp Male Flow (-2Hz · Balanced)" },
  { id: "energetic", label: "High-Energy Bold Flow (-1Hz · Punchy)" },
] as const;
export type NarratorPitchPreset = (typeof NARRATOR_PITCH_PRESETS)[number]["id"];

export const AUDIO_MOOD_OPTIONS = [
  "Warm Storytelling",
  "Inspiring Cinematic",
  "Upbeat Creator",
  "Calm Focus",
] as const;
export type AudioMoodOption = (typeof AUDIO_MOOD_OPTIONS)[number];

export const CAPTION_ACCENT_PRESETS = [
  { hex: "#fbbf24", label: "Amber Gold" },
  { hex: "#38bdf8", label: "Sky Cyan" },
  { hex: "#34d399", label: "Emerald" },
  { hex: "#fb7185", label: "Coral Rose" },
  { hex: "#a78bfa", label: "Electric Violet" },
] as const;
