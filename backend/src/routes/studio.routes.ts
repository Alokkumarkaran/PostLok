import { Router } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import { BrandVoice } from "../models/BrandVoice";
import { GeneratedPost } from "../models/GeneratedPost";
import { analyzeRawPostWithGemini } from "../services/agentOrchestrator";
import { renderReelMp4WithFfmpeg } from "../services/ffmpegVideoService";
import {
  generateStoryboardVisuals,
  generateVisualForPost,
} from "../services/imageService";
import { extractSinglePostFromUrl } from "../services/scraperService";
import { synthesizeStoryboardVoiceovers } from "../services/ttsService";
import {
  generateHumanPost,
  generateVideoPlanForPost,
  refineHumanPost,
  type BrandVoiceContext,
} from "../services/writingEngine";
import {
  AI_MODELS,
  MAX_VIDEO_SCENE_COUNT,
  type AspectRatio,
  type CaptionStyle,
  type ContentLanguage,
  type ImageModelId,
  type ImageStyle,
  type NarratorPitchPreset,
  type SocialPlatform,
  type VideoMotionStyle,
} from "../shared/constants";
import type {
  RefineAction,
  StudioGenerateInput,
  VideoSceneDTO,
} from "../shared/types";
import { asyncHandler, sendApiError } from "../utils/apiHelpers";
import {
  getStudioJobProgress,
  setStudioJobProgress,
} from "../utils/jobProgressStore";

export const studioRouter = Router();

async function resolveVoiceAudioOptions(
  collectionId?: string,
  brandVoiceId?: string | null
): Promise<{
  narratorVoice?: string;
  narratorPitch?: NarratorPitchPreset;
  voiceSampleDataUrl?: string;
  captionStyle?: CaptionStyle;
  captionAccentColor?: string;
}> {
  if (!isMongoConfigured()) return {};
  try {
    await connectToDatabase();
    const scope = collectionId ? { collectionId } : {};
    const fields =
      "narratorVoice narratorPitch voiceSampleDataUrl captionStyle captionAccentColor";
    let voice = brandVoiceId
      ? await BrandVoice.findOne({ _id: brandVoiceId, ...scope })
          .select(fields)
          .lean()
      : null;
    if (!voice) {
      voice = await BrandVoice.findOne({ ...scope, isDefault: true })
        .select(fields)
        .lean();
    }
    if (!voice) {
      // Fallback to most recently updated voice in this collection so uploaded samples aren't missed
      voice = await BrandVoice.findOne(scope)
        .sort({ updatedAt: -1 })
        .select(fields)
        .lean();
    }
    if (!voice) return {};
    return {
      narratorVoice: voice.narratorVoice || "auto",
      narratorPitch: voice.narratorPitch || "warm",
      voiceSampleDataUrl: voice.voiceSampleDataUrl || undefined,
      captionStyle: voice.captionStyle || undefined,
      captionAccentColor: voice.captionAccentColor || undefined,
    };
  } catch {
    return {};
  }
}

studioRouter.get(
  "/voice-status",
  asyncHandler(async (req: ScopedRequest, res) => {
    const localTtsConfigured = Boolean(process.env.LOCAL_TTS_URL?.trim());
    const voiceOpts = await resolveVoiceAudioOptions(req.collectionId);
    return res.json({
      localTtsConfigured,
      hasSavedVoiceSample: Boolean(voiceOpts.voiceSampleDataUrl),
      narratorVoice: voiceOpts.narratorVoice || "auto",
    });
  })
);

studioRouter.get("/generate", (req, res) => {
  const jobId = typeof req.query.jobId === "string" ? req.query.jobId : "";
  if (!jobId) {
    return res.json({ progress: null });
  }
  return res.json({ progress: getStudioJobProgress(jobId) });
});

studioRouter.post(
  "/extract-url",
  asyncHandler(async (req, res) => {
    const body = (req.body || {}) as { url?: string };
    const url = body.url?.trim();
    if (!url) {
      return res.status(400).json({ error: "Please enter a post or video URL." });
    }

    const extracted = await extractSinglePostFromUrl(url);
    const analysis = await analyzeRawPostWithGemini({
      platform: extracted.platform,
      originalText: extracted.text,
      metrics: extracted.metrics,
    }).catch(() => undefined);

    return res.json({
      extracted: {
        ...extracted,
        analysis,
      },
    });
  })
);

studioRouter.post("/generate", async (req: ScopedRequest, res) => {
  let activeJobId: string | undefined;
  let currentStep = 0;
  let currentProgress = 6;
  const pushProgress = (
    step: number,
    progressPct: number,
    message: string,
    extra?: { done?: boolean; warning?: string; error?: string }
  ) => {
    currentStep = step;
    currentProgress = progressPct;
    setStudioJobProgress(activeJobId, {
      step,
      progressPct,
      message,
      done: extra?.done ?? false,
      ...(extra?.warning ? { warning: extra.warning } : {}),
      ...(extra?.error ? { error: extra.error } : {}),
    });
  };
  try {
    const collectionId = req.collectionId;
    const scope = collectionId ? { collectionId } : {};
    const body = (req.body || {}) as Partial<StudioGenerateInput> & {
      jobId?: string;
    };
    activeJobId = body.jobId;

    const rawUrl = body.postUrl?.trim() || "";
    const hasUrlMode = body.mode === "url";

    if (!hasUrlMode && (!body.inputRaw || !body.inputRaw.trim())) {
      return res
        .status(400)
        .json({ error: "Please enter an idea, source post, or post link." });
    }
    if (hasUrlMode && !rawUrl && !body.inputRaw?.trim()) {
      return res
        .status(400)
        .json({ error: "Please paste a public post or video link." });
    }

    let resolvedInputRaw = (body.inputRaw || "").trim();
    let extractedSource:
      | (Awaited<ReturnType<typeof extractSinglePostFromUrl>> & {
          analysis?: Awaited<ReturnType<typeof analyzeRawPostWithGemini>>;
        })
      | undefined;

    // Only scrape rawUrl when in "url" mode and the user hasn't already supplied/extracted text
    if (hasUrlMode && rawUrl && !resolvedInputRaw) {
      pushProgress(0, 6, "Extracting & analyzing post from your link (100% Free)...");
      const extractTimeout = new Promise<never>((_, reject) =>
        setTimeout(
          () =>
            reject(
              new Error(
                "Link extraction timed out. Switch to 'From Idea' or paste the article text directly."
              )
            ),
          22000
        )
      );
      const extracted = await Promise.race([
        extractSinglePostFromUrl(rawUrl),
        extractTimeout,
      ]);
      const analysis = await analyzeRawPostWithGemini({
        platform: extracted.platform,
        originalText: extracted.text,
        metrics: extracted.metrics,
      }).catch(() => undefined);

      extractedSource = { ...extracted, analysis };
      resolvedInputRaw = extracted.text;
    }

    const platform = body.platform || "facebook";
    const language = body.language || "English";
    const tone = body.tone || "Sharp & Conversational";
    const length = body.length || "medium";
    const framework = body.framework || "Auto-Rotate";
    const imageStyle = body.imageStyle || "Editorial Photography";
    const autoGenerateVideo = body.autoGenerateVideo ?? true;
    const aspectRatio = autoGenerateVideo ? "9:16" : body.aspectRatio || "9:16";
    const imageModel = body.imageModel || AI_MODELS.imageDefault;
    const generateImage = body.generateImage ?? true;

    pushProgress(
      0,
      10,
      "Stage 1/5: Checking last 15 posts in MongoDB for uniqueness..."
    );

    let brandVoice: BrandVoiceContext | undefined;
    let resolvedVoiceId: string | null = null;
    let narratorVoice: string | undefined;
    let narratorPitch: NarratorPitchPreset | undefined;
    let voiceSampleDataUrl: string | undefined;
    let voiceCaptionStyle: CaptionStyle | undefined;
    let voiceAccentColor: string | undefined;
    const mongoReady = isMongoConfigured();

    if (mongoReady) {
      await connectToDatabase();
      if (body.brandVoiceId) {
        const found = await BrandVoice.findOne({
          _id: body.brandVoiceId,
          ...scope,
        }).lean();
        if (found) {
          resolvedVoiceId = String(found._id);
          narratorVoice = found.narratorVoice;
          narratorPitch = found.narratorPitch;
          voiceSampleDataUrl = found.voiceSampleDataUrl || undefined;
          voiceCaptionStyle = found.captionStyle || undefined;
          voiceAccentColor = found.captionAccentColor || undefined;
          brandVoice = {
            name: found.name,
            pageHandle: found.pageHandle,
            targetAudience: found.targetAudience,
            toneGuidelines: found.toneGuidelines,
            bannedWords: found.bannedWords,
          };
        }
      } else {
        const defaultVoice =
          (await BrandVoice.findOne({ ...scope, isDefault: true }).lean()) ||
          (await BrandVoice.findOne(scope).sort({ updatedAt: -1 }).lean());
        if (defaultVoice) {
          resolvedVoiceId = String(defaultVoice._id);
          narratorVoice = defaultVoice.narratorVoice;
          narratorPitch = defaultVoice.narratorPitch;
          voiceSampleDataUrl = defaultVoice.voiceSampleDataUrl || undefined;
          voiceCaptionStyle = defaultVoice.captionStyle || undefined;
          voiceAccentColor = defaultVoice.captionAccentColor || undefined;
          brandVoice = {
            name: defaultVoice.name,
            pageHandle: defaultVoice.pageHandle,
            targetAudience: defaultVoice.targetAudience,
            toneGuidelines: defaultVoice.toneGuidelines,
            bannedWords: defaultVoice.bannedWords,
          };
        }
      }
    }

    pushProgress(
      1,
      26,
      "Stage 2/5: Crafting copy, captions, audio narration & 5 image prompts..."
    );

    const mergedKeywords = Array.from(
      new Set([
        ...(body.customKeywords || []),
        ...(extractedSource?.analysis?.extractedKeywords || []),
      ])
    ).slice(0, 8);

    let stage2Tick = 26;
    const generated = await generateHumanPost({
      collectionId,
      mode: body.mode === "url" ? "repurpose" : body.mode || "idea",
      inputRaw: resolvedInputRaw,
      platform,
      language,
      tone,
      length,
      framework,
      brandVoice,
      customKeywords: mergedKeywords,
      imageStyle,
      aspectRatio,
      recommendedAngle: extractedSource?.analysis?.recommendedAngle,
      onStatus: (statusMsg) => {
        stage2Tick = Math.min(44, stage2Tick + 3);
        pushProgress(1, stage2Tick, `Stage 2/5: ${statusMsg}`);
      },
    });

    let imageUrl = "";
    let actualImageModel: string = imageModel;
    let imageWarning = "";
    let videoUrl = "";
    let videoDurationSec = generated.videoPlan.videoDurationSec;
    let videoWarning = "";
    let resolvedVideoScenes = generated.videoPlan.videoScenes;

    if (generateImage) {
      try {
        if (autoGenerateVideo) {
          const totalSceneTarget = Math.max(1, generated.videoPlan.videoScenes.length);
          pushProgress(
            2,
            48,
            `Stage 3/5: Generating ${totalSceneTarget} distinct 9:16 Cloudflare FLUX scene visuals...`
          );

          const storyboard = await generateStoryboardVisuals({
            scenes: generated.videoPlan.videoScenes,
            imageStyle,
            aspectRatio: "9:16",
            model: imageModel,
            hookContext: generated.hookLine,
            onSceneProgress: (doneCount, totalCount, sceneNumber, warn) => {
              const scenePct = 48 + Math.round((doneCount / Math.max(1, totalCount)) * 18);
              pushProgress(
                2,
                scenePct,
                warn
                  ? `Scene ${sceneNumber}/${totalCount} fallback (${warn.slice(0, 60)})`
                  : `Stage 3/5: Scene ${doneCount}/${totalCount} visual ready (9:16 FLUX)`,
                warn ? { warning: warn } : undefined
              );
            },
          });
          resolvedVideoScenes = storyboard.scenes;
          imageUrl =
            storyboard.scenes.find((s) => Boolean(s.imageUrl))?.imageUrl || "";
          actualImageModel = storyboard.modelUsed;
          if (storyboard.warnings.length > 0 && !imageUrl) {
            imageWarning = storyboard.warnings[0];
          }
        } else {
          pushProgress(
            2,
            58,
            "Stage 3/3: Rendering feed visual via Cloudflare FLUX..."
          );
          const visual = await generateVisualForPost({
            imagePrompt: generated.imagePrompt,
            imageStyle,
            aspectRatio,
            model: imageModel,
            hookContext: generated.hookLine,
          });
          imageUrl = visual.imageUrl;
          actualImageModel = visual.modelUsed;
        }
      } catch (imgErr) {
        imageWarning =
          imgErr instanceof Error
            ? imgErr.message
            : "Image generation failed; post text saved.";
      }
    }

    if (generateImage && autoGenerateVideo && imageUrl) {
      try {
        pushProgress(
          3,
          68,
          `Stage 4/5: Synthesizing synced ${language} voiceover & preparing captions...`
        );

        const mp4Result = await renderReelMp4WithFfmpeg({
          scenes: resolvedVideoScenes,
          fallbackImageUrl: imageUrl,
          language,
          hookOverlay: generated.videoPlan.videoHookOverlay,
          motionStyle: generated.videoPlan.videoMotionStyle,
          captionStyle: voiceCaptionStyle || "typing",
          accentColor: voiceAccentColor || generated.videoPlan.videoAccentColor,
          narratorVoice,
          narratorPitch,
          voiceSampleDataUrl,
          audioMood: generated.videoPlan.audioMood,
          onProgress: (pct, msg) => {
            pushProgress(
              pct < 20 ? 3 : 4,
              Math.min(99, 68 + Math.round(pct * 0.3)),
              msg
            );
          },
        });
        videoUrl = mp4Result.videoUrl;
        videoDurationSec = mp4Result.durationSec;
        if (mp4Result.updatedScenes && mp4Result.updatedScenes.length > 0) {
          resolvedVideoScenes = mp4Result.updatedScenes;
        }
        if (mp4Result.voiceWarning) {
          videoWarning = mp4Result.voiceWarning;
        }
      } catch (vidErr) {
        videoWarning =
          vidErr instanceof Error
            ? vidErr.message
            : `FFmpeg MP4 render skipped; ${resolvedVideoScenes.length} scenes still saved.`;
      }
    }

    const combinedWarning = videoWarning || imageWarning || undefined;
    pushProgress(
      5,
      100,
      videoUrl
        ? `Complete! Post, ${resolvedVideoScenes.length} Cloudflare visuals, audio & 9:16 MP4 Reel ready.`
        : "Complete! Post & visuals ready.",
      { done: true, warning: combinedWarning }
    );

    if (mongoReady) {
      const saved = await GeneratedPost.create({
        ...(collectionId ? { collectionId } : {}),
        origin: "manual",
        brandVoiceId: resolvedVoiceId,
        inputRaw: resolvedInputRaw,
        platform,
        language,
        tone,
        frameworkUsed: generated.frameworkUsed,
        openingPattern: generated.openingPattern,
        hookLine: generated.hookLine,
        postBody: generated.postBody,
        engagementCta: generated.engagementCta,
        hashtags: generated.hashtags,
        keywordsUsed: generated.keywordsUsed,
        alternateHooks: generated.alternateHooks,
        imagePrompt: generated.imagePrompt,
        imageUrl,
        imageStyle,
        aspectRatio,
        imageModelUsed: actualImageModel,
        videoPrompt: generated.videoPlan.videoPrompt,
        videoMotionStyle: generated.videoPlan.videoMotionStyle,
        videoHookOverlay: generated.videoPlan.videoHookOverlay,
        videoCaptions: generated.videoPlan.videoCaptions,
        videoAccentColor: generated.videoPlan.videoAccentColor,
        videoDurationSec,
        videoUrl,
        narrationScript: generated.videoPlan.narrationScript,
        audioMood: generated.videoPlan.audioMood,
        videoScenes: resolvedVideoScenes,
        youtubeTitle: generated.youtubeTitle,
        youtubeDescription: generated.youtubeDescription,
        youtubeTags: generated.youtubeTags,
        instagramHashtags: generated.instagramHashtags,
        analytics: generated.analytics,
        status: "ready",
        isFavorite: false,
      });

      return res.json({
        post: saved.toObject(),
        extractedSource,
        writerModelUsed: generated.modelUsed,
        imageWarning: imageWarning || undefined,
        videoWarning: videoWarning || undefined,
        savedToDatabase: true,
      });
    }

    return res.json({
      post: {
        _id: `temp-${Date.now()}`,
        origin: "manual",
        brandVoiceId: null,
        inputRaw: resolvedInputRaw,
        platform,
        language,
        tone,
        frameworkUsed: generated.frameworkUsed,
        openingPattern: generated.openingPattern,
        hookLine: generated.hookLine,
        postBody: generated.postBody,
        engagementCta: generated.engagementCta,
        hashtags: generated.hashtags,
        keywordsUsed: generated.keywordsUsed,
        alternateHooks: generated.alternateHooks,
        imagePrompt: generated.imagePrompt,
        imageUrl,
        imageStyle,
        aspectRatio,
        imageModelUsed: actualImageModel,
        videoPrompt: generated.videoPlan.videoPrompt,
        videoMotionStyle: generated.videoPlan.videoMotionStyle,
        videoHookOverlay: generated.videoPlan.videoHookOverlay,
        videoCaptions: generated.videoPlan.videoCaptions,
        videoAccentColor: generated.videoPlan.videoAccentColor,
        videoDurationSec,
        videoUrl,
        narrationScript: generated.videoPlan.narrationScript,
        audioMood: generated.videoPlan.audioMood,
        videoScenes: resolvedVideoScenes,
        youtubeTitle: generated.youtubeTitle,
        youtubeDescription: generated.youtubeDescription,
        youtubeTags: generated.youtubeTags,
        instagramHashtags: generated.instagramHashtags,
        analytics: generated.analytics,
        status: "draft",
        isFavorite: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      writerModelUsed: generated.modelUsed,
      extractedSource,
      imageWarning: imageWarning || undefined,
      videoWarning: videoWarning || undefined,
      savedToDatabase: false,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Generation failed";
    setStudioJobProgress(activeJobId, {
      step: currentStep,
      progressPct: currentProgress,
      message: errMsg,
      done: true,
      error: errMsg,
    });
    return sendApiError(res, err, "Failed to generate post");
  }
});

studioRouter.post(
  "/image",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      postId?: string;
      imagePrompt: string;
      imageStyle?: ImageStyle;
      aspectRatio?: AspectRatio;
      imageModel?: ImageModelId;
      tweakInstruction?: string;
      hookContext?: string;
    };

    if (!body.imagePrompt?.trim()) {
      return res
        .status(400)
        .json({ error: "imagePrompt is required to generate an image." });
    }

    const imageStyle = body.imageStyle || "Editorial Photography";
    const aspectRatio = body.aspectRatio || "4:5";
    const imageModel = body.imageModel || AI_MODELS.imageDefault;

    const result = await generateVisualForPost({
      imagePrompt: body.imagePrompt.trim(),
      imageStyle,
      aspectRatio,
      model: imageModel,
      tweakInstruction: body.tweakInstruction,
      hookContext: body.hookContext,
    });

    if (
      body.postId &&
      !body.postId.startsWith("temp-") &&
      isMongoConfigured()
    ) {
      await connectToDatabase();
      const scope = req.collectionId ? { collectionId: req.collectionId } : {};
      await GeneratedPost.findOneAndUpdate(
        { _id: body.postId, ...scope },
        {
          imageUrl: result.imageUrl,
          imagePrompt: body.imagePrompt.trim(),
          imageStyle,
          aspectRatio,
          imageModelUsed: result.modelUsed,
        }
      );
    }

    return res.json(result);
  })
);

studioRouter.post(
  "/refine",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      postId?: string;
      action: RefineAction;
      platform?: SocialPlatform;
      language?: ContentLanguage;
      hookLine: string;
      postBody: string;
      engagementCta: string;
      alternateHooks?: string[];
      whyItWorks?: string;
    };

    if (!body.action || !body.hookLine || !body.postBody) {
      return res
        .status(400)
        .json({ error: "Missing refinement action or post content." });
    }

    const refined = await refineHumanPost({
      action: body.action,
      platform: body.platform || "facebook",
      language: body.language || "English",
      hookLine: body.hookLine,
      postBody: body.postBody,
      engagementCta: body.engagementCta || "",
      alternateHooks: body.alternateHooks || [],
      whyItWorks: body.whyItWorks,
    });

    if (
      body.postId &&
      !body.postId.startsWith("temp-") &&
      isMongoConfigured()
    ) {
      await connectToDatabase();
      const scope = req.collectionId ? { collectionId: req.collectionId } : {};
      await GeneratedPost.findOneAndUpdate(
        { _id: body.postId, ...scope },
        {
          hookLine: refined.hookLine,
          postBody: refined.postBody,
          engagementCta: refined.engagementCta,
          alternateHooks: refined.alternateHooks,
          analytics: refined.analytics,
        }
      );
    }

    return res.json(refined);
  })
);

studioRouter.post(
  "/tts",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      scenes?: VideoSceneDTO[];
      language?: ContentLanguage;
      brandVoiceId?: string;
      audioMood?: string;
    };

    if (!Array.isArray(body.scenes) || body.scenes.length === 0) {
      return res.status(400).json({
        error: "At least one storyboard scene is required for audio synthesis.",
      });
    }

    const voiceOpts = await resolveVoiceAudioOptions(
      req.collectionId,
      body.brandVoiceId
    );
    const { scenes, audioGeneratedCount } = await synthesizeStoryboardVoiceovers(
      body.scenes.slice(0, MAX_VIDEO_SCENE_COUNT),
      body.language || "English",
      { ...voiceOpts, audioMood: body.audioMood }
    );

    return res.json({ scenes, audioGeneratedCount });
  })
);

studioRouter.post(
  "/video-plan",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      postId?: string;
      hookLine: string;
      postBody?: string;
      engagementCta?: string;
      imagePrompt: string;
      language?: ContentLanguage;
      preferredMotionStyle?: VideoMotionStyle;
    };

    if (!body.hookLine?.trim() && !body.imagePrompt?.trim()) {
      return res.status(400).json({
        error: "hookLine or imagePrompt is required to build a video plan.",
      });
    }

    const plan = await generateVideoPlanForPost({
      hookLine: body.hookLine || "",
      postBody: body.postBody || "",
      engagementCta: body.engagementCta || "",
      imagePrompt: body.imagePrompt || body.hookLine || "",
      language: body.language || "English",
      preferredMotionStyle: body.preferredMotionStyle,
    });

    if (
      body.postId &&
      !body.postId.startsWith("temp-") &&
      isMongoConfigured()
    ) {
      await connectToDatabase();
      const scope = req.collectionId ? { collectionId: req.collectionId } : {};
      await GeneratedPost.findOneAndUpdate(
        { _id: body.postId, ...scope },
        {
          videoPrompt: plan.videoPrompt,
          videoMotionStyle: plan.videoMotionStyle,
          videoHookOverlay: plan.videoHookOverlay,
          videoCaptions: plan.videoCaptions,
          videoAccentColor: plan.videoAccentColor,
          videoDurationSec: plan.videoDurationSec,
          narrationScript: plan.narrationScript,
          audioMood: plan.audioMood,
          videoScenes: plan.videoScenes,
        }
      );
    }

    return res.json({ videoPlan: plan });
  })
);

studioRouter.post(
  "/video-render",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      postId?: string;
      scenes?: VideoSceneDTO[];
      fallbackImageUrl?: string;
      language?: ContentLanguage;
      hookOverlay?: string;
      motionStyle?: VideoMotionStyle;
      captionStyle?: CaptionStyle;
      accentColor?: string;
      videoPrompt?: string;
      audioMood?: string;
      customVoiceoverDataUrl?: string;
    };

    const scenes = Array.isArray(body.scenes) ? body.scenes : [];
    if (scenes.length === 0 && !body.fallbackImageUrl) {
      return res.status(400).json({
        error: "Scenes or imageUrl required to render FFmpeg MP4 Reel.",
      });
    }

    const scope = req.collectionId ? { collectionId: req.collectionId } : {};
    let resolvedBrandVoiceId: string | null = null;
    if (
      body.postId &&
      !body.postId.startsWith("temp-") &&
      isMongoConfigured()
    ) {
      await connectToDatabase();
      const postDoc = await GeneratedPost.findOne({ _id: body.postId, ...scope })
        .select("brandVoiceId")
        .lean();
      if (postDoc?.brandVoiceId) {
        resolvedBrandVoiceId = String(postDoc.brandVoiceId);
      }
    }

    const voiceOpts = await resolveVoiceAudioOptions(
      req.collectionId,
      resolvedBrandVoiceId
    );
    const result = await renderReelMp4WithFfmpeg({
      postId: body.postId,
      scenes,
      fallbackImageUrl: body.fallbackImageUrl,
      language: body.language || "English",
      hookOverlay: body.hookOverlay,
      motionStyle: body.motionStyle,
      captionStyle: body.captionStyle || voiceOpts.captionStyle,
      accentColor: body.accentColor || voiceOpts.captionAccentColor,
      narratorVoice: voiceOpts.narratorVoice,
      narratorPitch: voiceOpts.narratorPitch,
      voiceSampleDataUrl: voiceOpts.voiceSampleDataUrl,
      audioMood: body.audioMood,
      customVoiceoverDataUrl: body.customVoiceoverDataUrl,
    });

    if (
      body.postId &&
      !body.postId.startsWith("temp-") &&
      isMongoConfigured()
    ) {
      await connectToDatabase();
      await GeneratedPost.findOneAndUpdate(
        { _id: body.postId, ...scope },
        {
          videoUrl: result.videoUrl,
          videoDurationSec: result.durationSec,
          videoScenes: result.updatedScenes || scenes,
          ...(body.videoPrompt ? { videoPrompt: body.videoPrompt } : {}),
          ...(body.motionStyle ? { videoMotionStyle: body.motionStyle } : {}),
          ...(body.accentColor ? { videoAccentColor: body.accentColor } : {}),
          ...(body.hookOverlay ? { videoHookOverlay: body.hookOverlay } : {}),
        }
      );
    }

    return res.json(result);
  })
);

studioRouter.post(
  "/video-scenes",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      postId?: string;
      brandVoiceId?: string;
      hookLine: string;
      postBody?: string;
      engagementCta?: string;
      imagePrompt: string;
      language?: ContentLanguage;
      imageStyle?: ImageStyle;
      imageModel?: ImageModelId;
      preferredMotionStyle?: VideoMotionStyle;
      existingScenes?: VideoSceneDTO[];
      regeneratePlan?: boolean;
      customVoiceoverDataUrl?: string;
    };

    if (!body.hookLine?.trim() && !body.imagePrompt?.trim()) {
      return res.status(400).json({
        error: "hookLine or imagePrompt is required to build Reel scenes.",
      });
    }

    const needNewPlan =
      body.regeneratePlan ||
      !body.existingScenes ||
      body.existingScenes.length < 4;

    const plan = needNewPlan
      ? await generateVideoPlanForPost({
          hookLine: body.hookLine || "",
          postBody: body.postBody || "",
          engagementCta: body.engagementCta || "",
          imagePrompt: body.imagePrompt || body.hookLine || "",
          language: body.language || "English",
          preferredMotionStyle: body.preferredMotionStyle,
        })
      : {
          videoPrompt: "",
          videoMotionStyle:
            body.preferredMotionStyle ||
            ("Ken Burns Cinematic Zoom" as VideoMotionStyle),
          videoHookOverlay: body.hookLine.slice(0, 55),
          videoCaptions: body.existingScenes!.map((s) => s.caption),
          videoAccentColor: "#f59e0b",
          videoDurationSec: 15,
          videoScenes: body.existingScenes!,
        };

    const storyboard = await generateStoryboardVisuals({
      scenes: plan.videoScenes,
      imageStyle: body.imageStyle || "Editorial Photography",
      aspectRatio: "9:16",
      model: body.imageModel || AI_MODELS.imageDefault,
      hookContext: body.hookLine,
    });

    const resolvedPlan = {
      ...plan,
      videoScenes: storyboard.scenes,
    };

    const leadImageUrl =
      storyboard.scenes.find((s) => Boolean(s.imageUrl))?.imageUrl || "";

    let videoUrl = "";
    let videoDurationSec = resolvedPlan.videoDurationSec || 15;
    let voiceUsed: string | undefined;
    let voiceWarning: string | undefined;
    if (leadImageUrl) {
      const scope = req.collectionId ? { collectionId: req.collectionId } : {};
      let resolvedBrandVoiceId: string | null = body.brandVoiceId || null;
      if (
        !resolvedBrandVoiceId &&
        body.postId &&
        !body.postId.startsWith("temp-") &&
        isMongoConfigured()
      ) {
        await connectToDatabase();
        const postDoc = await GeneratedPost.findOne({ _id: body.postId, ...scope })
          .select("brandVoiceId")
          .lean();
        if (postDoc?.brandVoiceId) {
          resolvedBrandVoiceId = String(postDoc.brandVoiceId);
        }
      }
      const voiceOpts = await resolveVoiceAudioOptions(
        req.collectionId,
        resolvedBrandVoiceId
      );
      const mp4 = await renderReelMp4WithFfmpeg({
        postId: body.postId,
        scenes: resolvedPlan.videoScenes,
        fallbackImageUrl: leadImageUrl,
        language: body.language || "English",
        hookOverlay: resolvedPlan.videoHookOverlay,
        motionStyle: resolvedPlan.videoMotionStyle,
        captionStyle: voiceOpts.captionStyle,
        accentColor: voiceOpts.captionAccentColor || resolvedPlan.videoAccentColor,
        narratorVoice: voiceOpts.narratorVoice,
        narratorPitch: voiceOpts.narratorPitch,
        voiceSampleDataUrl: voiceOpts.voiceSampleDataUrl,
        audioMood: resolvedPlan.audioMood,
        customVoiceoverDataUrl: body.customVoiceoverDataUrl,
      });
      videoUrl = mp4.videoUrl;
      videoDurationSec = mp4.durationSec;
      voiceUsed = mp4.voiceUsed;
      voiceWarning = mp4.voiceWarning;
      if (mp4.updatedScenes && mp4.updatedScenes.length > 0) {
        resolvedPlan.videoScenes = mp4.updatedScenes;
      }
    }

    if (
      body.postId &&
      !body.postId.startsWith("temp-") &&
      isMongoConfigured()
    ) {
      await connectToDatabase();
      const updatePatch: Record<string, unknown> = {
        aspectRatio: "9:16",
        videoScenes: resolvedPlan.videoScenes,
        imageModelUsed: storyboard.modelUsed,
        videoDurationSec,
      };
      if (videoUrl) {
        updatePatch.videoUrl = videoUrl;
      }
      if (needNewPlan) {
        updatePatch.videoPrompt = resolvedPlan.videoPrompt;
        updatePatch.videoMotionStyle = resolvedPlan.videoMotionStyle;
        updatePatch.videoHookOverlay = resolvedPlan.videoHookOverlay;
        updatePatch.videoCaptions = resolvedPlan.videoCaptions;
        updatePatch.videoAccentColor = resolvedPlan.videoAccentColor;
        updatePatch.narrationScript = resolvedPlan.narrationScript;
        updatePatch.audioMood = resolvedPlan.audioMood;
      }
      if (leadImageUrl) {
        updatePatch.imageUrl = leadImageUrl;
      }
      const scope = req.collectionId ? { collectionId: req.collectionId } : {};
      await GeneratedPost.findOneAndUpdate(
        { _id: body.postId, ...scope },
        updatePatch
      );
    }

    return res.json({
      videoPlan: { ...resolvedPlan, videoDurationSec },
      imageUrl: leadImageUrl,
      videoUrl,
      voiceUsed,
      voiceWarning,
      modelUsed: storyboard.modelUsed,
      warnings: storyboard.warnings,
    });
  })
);
