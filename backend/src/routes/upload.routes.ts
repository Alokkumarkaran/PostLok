import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Type, type Part } from "@google/genai";
import { Router } from "express";
import multer from "multer";
import {
  generateStructuredJson,
  generateStructuredJsonMultimodal,
  getGenAIClient,
  isGeminiConfigured,
} from "../ai/genai";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import { BrandVoice } from "../models/BrandVoice";
import { GeneratedPost } from "../models/GeneratedPost";
import {
  saveGeneratedImage,
  saveGeneratedVideo,
} from "../services/storageService";
import { AI_MODELS, type ContentLanguage } from "../shared/constants";
import {
  buildFacebookFormat,
  buildInstagramFormat,
  buildYouTubeFormat,
} from "../shared/platformFormatter";
import { asyncHandler, sendApiError } from "../utils/apiHelpers";
import { computePostMetrics } from "../utils/readability";

export const uploadRouter = Router();

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const ALLOWED_VIDEO_MIMES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, os.tmpdir());
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase() || ".bin";
      cb(null, `postlok-upload-${Date.now()}-${crypto.randomBytes(4).toString("hex")}${ext}`);
    },
  }),
  limits: {
    fileSize: 120 * 1024 * 1024, // 120 MB max for manual video uploads
  },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || "").toLowerCase();
    if (ALLOWED_IMAGE_MIMES.has(mime) || ALLOWED_VIDEO_MIMES.has(mime)) {
      cb(null, true);
      return;
    }
    cb(
      new Error(
        `Unsupported file format (${mime || "unknown"}). Upload MP4/MOV/WebM video or JPG/PNG/WebP image.`
      )
    );
  },
});

interface UploadOptimizationJson {
  visualSummary: string;
  detectedHookMoment: string;
  emotionalTrigger: string;
  coverFrameTip: string;
  audioOrPacingTip: string;
  hookLine: string;
  postBody: string;
  engagementCta: string;
  hashtags: string[];
  instagramHashtags: string[];
  instagramAltText: string;
  youtubeTitle: string;
  youtubeDescription: string;
  youtubeTags: string[];
  keywordsUsed: string[];
  alternateHooks: string[];
  whyItWorks: string;
}

const UPLOAD_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    visualSummary: { type: Type.STRING },
    detectedHookMoment: { type: Type.STRING },
    emotionalTrigger: { type: Type.STRING },
    coverFrameTip: { type: Type.STRING },
    audioOrPacingTip: { type: Type.STRING },
    hookLine: { type: Type.STRING },
    postBody: { type: Type.STRING },
    engagementCta: { type: Type.STRING },
    hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
    instagramHashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
    instagramAltText: { type: Type.STRING },
    youtubeTitle: { type: Type.STRING },
    youtubeDescription: { type: Type.STRING },
    youtubeTags: { type: Type.ARRAY, items: { type: Type.STRING } },
    keywordsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
    alternateHooks: { type: Type.ARRAY, items: { type: Type.STRING } },
    whyItWorks: { type: Type.STRING },
  },
  required: [
    "visualSummary",
    "detectedHookMoment",
    "emotionalTrigger",
    "coverFrameTip",
    "audioOrPacingTip",
    "hookLine",
    "postBody",
    "engagementCta",
    "hashtags",
    "instagramHashtags",
    "instagramAltText",
    "youtubeTitle",
    "youtubeDescription",
    "youtubeTags",
    "keywordsUsed",
    "alternateHooks",
    "whyItWorks",
  ],
};

function sanitizeLanguage(raw: unknown): ContentLanguage {
  if (raw === "Hindi" || raw === "Hinglish" || raw === "English") return raw;
  return "Hindi";
}

function buildSystemInstruction(params: {
  mediaType: "image" | "video";
  language: ContentLanguage;
  tone: string;
  voiceContext?: string;
}): string {
  const langRule =
    params.language === "Hindi"
      ? "Write ALL viewer-facing copy (hookLine, postBody, engagementCta, youtubeTitle, youtubeDescription, alternateHooks) in natural, human Devanagari Hindi (avoid stiff textbook translations). Keep hashtag slugs clean."
      : params.language === "Hinglish"
        ? "Write ALL viewer-facing copy in crisp, everyday conversational Hinglish (Roman script, smart creator vibe)."
        : "Write ALL viewer-facing copy in crisp, natural, punchy human English (zero corporate jargon or AI cliches).";

  return [
    `You are an elite social media growth strategist and multimodal creative director optimizing a user-uploaded ${params.mediaType.toUpperCase()} for maximum organic reach across Facebook Page, Instagram (Feed/Reels), and YouTube Shorts.`,
    langRule,
    `Tone: ${params.tone}.`,
    params.voiceContext ? `Brand Voice: ${params.voiceContext}` : "",
    "RULES:",
    "- NEVER invent fake facts that contradict the visual media or the user's brief.",
    "- Facebook hookLine MUST fit under 120 characters to punch above the 'See more' fold.",
    "- postBody: short 1-2 line paragraphs, mobile-scannable, high dwell time, zero AI slop ('delve', 'unlock', 'game-changer', 'in today's fast-paced world').",
    "- engagementCta: a genuine question or save/share prompt that sparks real comments.",
    "- hashtags: 3-5 clean Facebook hashtags with # prefix.",
    "- instagramHashtags: 12-15 high-reach Instagram niche + broad hashtags with # prefix.",
    "- instagramAltText: 1 concise English accessibility/SEO description of the visual for Instagram's search algorithm.",
    "- youtubeTitle: high-CTR title <= 90 chars ending with #Shorts (if video).",
    "- youtubeDescription: 2-line keyword-rich hook + brief value summary + CTA + 3-5 hashtags.",
    "- youtubeTags: 10-14 clean YouTube search keyword tags (NO # prefix, combined length <= 450 chars).",
    "- alternateHooks: 3 genuinely distinct scroll-stopping alternate hooks.",
    "- visualSummary, detectedHookMoment, coverFrameTip, audioOrPacingTip: practical creator coaching based on what you actually see/hear.",
  ]
    .filter(Boolean)
    .join("\n");
}

async function waitForGeminiFileActive(fileName: string, timeoutMs = 45_000) {
  const ai = getGenAIClient();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const info = await ai.files.get({ name: fileName });
    const state = String(info.state || "").toUpperCase();
    if (state === "ACTIVE") return info;
    if (state === "FAILED") {
      throw new Error("Gemini could not process this video file format.");
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("Timed out waiting for Gemini video processing.");
}

uploadRouter.post(
  "/analyze",
  upload.single("file"),
  asyncHandler(async (req: ScopedRequest, res) => {
    const tempFilePath = req.file?.path;
    let uploadedGeminiFileName = "";

    try {
      if (!isGeminiConfigured()) {
        return res.status(503).json({
          error: "GEMINI_API_KEY is not configured on the backend server.",
        });
      }

      if (!req.file || !tempFilePath) {
        return res.status(400).json({
          error: "Please upload a video (MP4/MOV/WebM) or image (JPG/PNG/WebP).",
        });
      }

      const rawMime = (req.file.mimetype || "").toLowerCase();
      const normalizedMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
      const isVideo = ALLOWED_VIDEO_MIMES.has(normalizedMime);
      const mediaType: "image" | "video" = isVideo ? "video" : "image";

      const brief = String(req.body?.brief || "").trim();
      const language = sanitizeLanguage(req.body?.language);
      const tone =
        String(req.body?.tone || "").trim() || "Sharp & Conversational";
      const nicheKeywords = String(req.body?.nicheKeywords || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10);

      // Load active collection's default BrandVoice for consistent tone
      let resolvedVoiceId: string | null = null;
      let voiceContext = "";
      if (isMongoConfigured()) {
        await connectToDatabase();
        const scope = req.collectionId ? { collectionId: req.collectionId } : {};
        const voice = await BrandVoice.findOne({ ...scope, isDefault: true })
          .select("name pageHandle targetAudience toneGuidelines bannedWords")
          .lean();
        if (voice) {
          resolvedVoiceId = String(voice._id);
          voiceContext = [
            voice.name,
            voice.targetAudience ? `Audience: ${voice.targetAudience}` : "",
            voice.toneGuidelines ? `Style: ${voice.toneGuidelines}` : "",
            voice.bannedWords?.length
              ? `Avoid words: ${voice.bannedWords.join(", ")}`
              : "",
          ]
            .filter(Boolean)
            .join(" | ");
        }
      }

      // Persist uploaded media cleanly into backend/public/generated (+ Cloudinary mirror if configured)
      const fileBuffer = await fs.readFile(tempFilePath);
      let storedMediaUrl = "";
      if (isVideo) {
        const stored = await saveGeneratedVideo({
          buffer: fileBuffer,
          prefix: "postlok-upload-vid",
        });
        storedMediaUrl = stored.url;
      } else {
        const stored = await saveGeneratedImage({
          base64Data: fileBuffer.toString("base64"),
          mimeType: normalizedMime,
          prefix: "postlok-upload-img",
        });
        storedMediaUrl = stored.url;
      }

      const systemInstruction = buildSystemInstruction({
        mediaType,
        language,
        tone,
        voiceContext,
      });

      const userPrompt = [
        `Analyze this uploaded ${mediaType.toUpperCase()} carefully and create a complete, algorithm-friendly multi-platform publishing package (Facebook Page, Instagram Feed/Reels, YouTube Shorts).`,
        `Original filename: ${req.file.originalname || "media"}`,
        `File size: ${(req.file.size / (1024 * 1024)).toFixed(2)} MB`,
        brief
          ? `Creator brief / context:\n"""\n${brief.slice(0, 2000)}\n"""`
          : "Creator brief: (No extra brief provided — rely closely on the visual/audio content.)",
        nicheKeywords.length > 0
          ? `Preferred niche keywords: ${nicheKeywords.join(", ")}`
          : "",
        "Return ONLY valid JSON matching the requested schema.",
      ]
        .filter(Boolean)
        .join("\n\n");

      let analysisMode: "multimodal" | "brief-fallback" = "multimodal";
      let modelUsed: string = AI_MODELS.writerPrimary;
      let parsed: UploadOptimizationJson;
      let fallbackNote = "";

      try {
        const parts: Part[] = [];
        if (isVideo) {
          if (req.file.size <= 16 * 1024 * 1024) {
            parts.push({
              inlineData: {
                mimeType: normalizedMime,
                data: fileBuffer.toString("base64"),
              },
            });
          } else {
            const ai = getGenAIClient();
            const remote = await ai.files.upload({
              file: tempFilePath,
              config: { mimeType: normalizedMime },
            });
            if (!remote.name || !remote.uri) {
              throw new Error("Gemini Files API did not return a valid file URI.");
            }
            uploadedGeminiFileName = remote.name;
            const activeFile = await waitForGeminiFileActive(remote.name, 45_000);
            parts.push({
              fileData: {
                fileUri: activeFile.uri || remote.uri,
                mimeType: activeFile.mimeType || normalizedMime,
              },
            });
          }
        } else {
          parts.push({
            inlineData: {
              mimeType: normalizedMime,
              data: fileBuffer.toString("base64"),
            },
          });
        }
        parts.push({ text: userPrompt });

        const result = await generateStructuredJsonMultimodal<UploadOptimizationJson>({
          model: AI_MODELS.triage,
          fallbackModels: [AI_MODELS.writerPrimary, AI_MODELS.writerFallback],
          systemInstruction,
          parts,
          responseSchema: UPLOAD_ANALYSIS_SCHEMA,
          temperature: 0.72,
          maxOutputTokens: 2048,
        });
        parsed = result.data;
        modelUsed = result.modelUsed;
      } catch (mmErr) {
        analysisMode = "brief-fallback";
        fallbackNote =
          mmErr instanceof Error
            ? `Media stream skipped (${mmErr.message.slice(0, 120)}); generated optimized metadata from your brief & filename.`
            : "Generated optimized metadata from your brief.";

        const textFallback = await generateStructuredJson<UploadOptimizationJson>({
          model: AI_MODELS.writerPrimary,
          fallbackModel: AI_MODELS.writerFallback,
          systemInstruction,
          prompt: userPrompt,
          responseSchema: UPLOAD_ANALYSIS_SCHEMA,
          temperature: 0.78,
          maxOutputTokens: 1800,
        });
        parsed = textFallback.data;
        modelUsed = textFallback.modelUsed;
      }

      const hookLine = (parsed.hookLine || "").trim() || brief.slice(0, 110) || "Check this out";
      const postBody = (parsed.postBody || "").trim() || brief || parsed.visualSummary || "";
      const engagementCta =
        (parsed.engagementCta || "").trim() ||
        (language === "Hindi"
          ? "आपका इस पर क्या विचार है? कमेंट में बताएं!"
          : "What is your take on this? Drop a comment below!");

      const fbFormatted = buildFacebookFormat({
        hookLine,
        postBody,
        engagementCta,
        hashtags: parsed.hashtags || [],
      });

      const igFormatted = buildInstagramFormat({
        hookLine,
        postBody,
        engagementCta,
        hashtags: parsed.hashtags || [],
        instagramHashtags: parsed.instagramHashtags || [],
        keywordsUsed: parsed.keywordsUsed || nicheKeywords,
        language,
        videoUrl: isVideo ? storedMediaUrl : undefined,
      });

      const ytFormatted = buildYouTubeFormat({
        hookLine,
        postBody,
        engagementCta,
        hashtags: parsed.hashtags || [],
        keywordsUsed: parsed.keywordsUsed || nicheKeywords,
        language,
        youtubeTitle: parsed.youtubeTitle,
        youtubeDescription: parsed.youtubeDescription,
        youtubeTags: parsed.youtubeTags,
        videoUrl: isVideo ? storedMediaUrl : undefined,
      });

      const analytics = computePostMetrics({
        hookLine,
        postBody,
        engagementCta,
        modelWhyItWorks: parsed.whyItWorks,
      });

      const postPayload = {
        ...(req.collectionId ? { collectionId: req.collectionId } : {}),
        origin: "manual" as const,
        brandVoiceId: resolvedVoiceId,
        inputRaw:
          brief || `[Manual ${mediaType} upload: ${req.file.originalname || "media"}]`,
        platform: "facebook" as const,
        language,
        tone,
        frameworkUsed: "Manual Media Optimizer",
        openingPattern: parsed.emotionalTrigger || "Visual Hook",
        hookLine,
        postBody,
        engagementCta,
        hashtags: fbFormatted.hashtags,
        keywordsUsed: Array.from(
          new Set([...(parsed.keywordsUsed || []), ...nicheKeywords])
        ).slice(0, 10),
        alternateHooks: (parsed.alternateHooks || []).slice(0, 4),
        imagePrompt: parsed.instagramAltText || parsed.visualSummary || "",
        imageUrl: isVideo ? "" : storedMediaUrl,
        imageStyle: "Editorial Photography" as const,
        aspectRatio: isVideo ? ("9:16" as const) : ("4:5" as const),
        imageModelUsed: "manual-upload",
        videoUrl: isVideo ? storedMediaUrl : "",
        videoHookOverlay: parsed.detectedHookMoment?.slice(0, 65) || hookLine.slice(0, 65),
        youtubeTitle: ytFormatted.title,
        youtubeDescription: ytFormatted.description,
        youtubeTags: ytFormatted.tags,
        instagramHashtags: igFormatted.hashtags,
        analytics,
        // ALWAYS save as draft — user MUST preview and confirm before posting!
        status: "draft" as const,
        isFavorite: false,
      };

      const savedPost = isMongoConfigured()
        ? (await GeneratedPost.create(postPayload)).toObject()
        : {
            _id: `temp-${Date.now()}`,
            ...postPayload,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

      return res.json({
        post: savedPost,
        mediaType,
        mediaUrl: storedMediaUrl,
        analysisMode,
        modelUsed,
        fallbackNote: fallbackNote || undefined,
        analysis: {
          visualSummary: parsed.visualSummary,
          detectedHookMoment: parsed.detectedHookMoment,
          emotionalTrigger: parsed.emotionalTrigger,
          coverFrameTip: parsed.coverFrameTip,
          audioOrPacingTip: parsed.audioOrPacingTip,
          instagramAltText: parsed.instagramAltText,
          whyItWorks: parsed.whyItWorks,
        },
        savedToDatabase: isMongoConfigured(),
      });
    } catch (err) {
      return sendApiError(res, err, "Failed to analyze uploaded media");
    } finally {
      if (tempFilePath) {
        await fs.unlink(tempFilePath).catch(() => {});
      }
      if (uploadedGeminiFileName) {
        try {
          const ai = getGenAIClient();
          await ai.files.delete({ name: uploadedGeminiFileName });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  })
);
