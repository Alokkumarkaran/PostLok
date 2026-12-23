import {
  AI_MODELS,
  MAX_VIDEO_SCENE_COUNT,
  type AspectRatio,
  type ImageModelId,
  type ImageStyle,
} from "../shared/constants";
import type { VideoSceneDTO } from "../shared/types";
import { getGenAIClient } from "../ai/genai";
import { saveGeneratedImage } from "./storageService";

export interface GenerateVisualParams {
  imagePrompt: string;
  imageStyle: ImageStyle;
  aspectRatio: AspectRatio;
  model?: ImageModelId;
  tweakInstruction?: string;
  hookContext?: string;
}

export interface GenerateVisualResult {
  imageUrl: string;
  finalPrompt: string;
  modelUsed: string;
  storageProvider: string;
}

export function isCloudflareImageConfigured(): boolean {
  const url = process.env.CLOUDFLARE_IMAGE_API_URL?.trim();
  const key = process.env.CLOUDFLARE_IMAGE_API_KEY?.trim();
  return Boolean(url && key);
}

function getStyleArtDirection(style: ImageStyle): string {
  switch (style) {
    case "Editorial Photography":
      return "Editorial 35mm photography, shallow DOF, authentic textures, dramatic rim lighting";
    case "Bold Minimalist Quote Card":
      return "Dark obsidian minimalist studio aesthetic, clean geometric focal subject, negative space";
    case "Clean Visual Metaphor / Infographic":
      return "Minimalist 3D conceptual visual metaphor, matte studio backdrop, sharp symbolic lighting";
    case "Cinematic Storytelling":
      return "Anamorphic film still, golden-hour highlight vs deep shadow contrast, emotional depth";
    case "Modern Flat Illustration":
      return "Sleek contemporary vector editorial illustration, bold refined palette, crisp geometric shapes";
  }
}

function getRatioFramingHint(ratio: AspectRatio): string {
  switch (ratio) {
    case "4:5":
      return "4:5 vertical portrait";
    case "9:16":
      return "9:16 vertical Reel frame";
    case "16:9":
      return "16:9 wide cinematic frame";
    default:
      return "1:1 square frame";
  }
}

function buildFinalVisualPrompt(params: GenerateVisualParams): string {
  const parts = [
    `${getStyleArtDirection(params.imageStyle)}, ${getRatioFramingHint(params.aspectRatio)}.`,
    params.imagePrompt.trim(),
    params.tweakInstruction?.trim() ? `Adjust: ${params.tweakInstruction.trim()}.` : "",
    params.hookContext && params.imageStyle === "Bold Minimalist Quote Card"
      ? `Mood: "${params.hookContext.slice(0, 64)}".`
      : "",
    "High contrast, ultra-clean composition, zero text, no watermarks.",
  ];

  return parts.filter(Boolean).join(" ");
}

/**
 * Generates an image via the user's Cloudflare Workers AI FLUX.1 Schnell endpoint
 * using server-side CLOUDFLARE_IMAGE_API_URL and CLOUDFLARE_IMAGE_API_KEY.
 */
async function callCloudflareFluxModel(
  prompt: string
): Promise<{ base64Data: string; mimeType: string }> {
  const apiUrl = process.env.CLOUDFLARE_IMAGE_API_URL?.trim();
  const apiKey = process.env.CLOUDFLARE_IMAGE_API_KEY?.trim();

  if (!apiUrl || !apiKey) {
    throw new Error(
      "Cloudflare Image API is not configured. Set CLOUDFLARE_IMAGE_API_URL and CLOUDFLARE_IMAGE_API_KEY in .env."
    );
  }

  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ prompt }),
        signal: AbortSignal.timeout(45000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        let parsedMsg = `Cloudflare Worker HTTP ${res.status}`;
        try {
          const parsed = JSON.parse(errText) as {
            error?: string;
            details?: string;
          };
          parsedMsg = parsed.details || parsed.error || parsedMsg;
        } catch {
          if (errText) parsedMsg = `${parsedMsg}: ${errText.slice(0, 160)}`;
        }
        throw new Error(parsedMsg);
      }

      const contentType = (res.headers.get("content-type") || "").toLowerCase();

      if (contentType.includes("application/json")) {
        const data = (await res.json()) as { image?: string };
        if (!data.image) {
          throw new Error("Cloudflare Worker returned JSON without image data.");
        }
        return { base64Data: data.image, mimeType: "image/jpeg" };
      }

      const arrayBuf = await res.arrayBuffer();
      if (!arrayBuf || arrayBuf.byteLength === 0) {
        throw new Error("Cloudflare Worker returned an empty image body.");
      }

      const base64Data = Buffer.from(arrayBuf).toString("base64");
      const mimeType = contentType.startsWith("image/")
        ? contentType.split(";")[0]
        : "image/jpeg";

      return { base64Data, mimeType };
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Cloudflare Workers AI image generation failed.");
}

async function callGeminiImageModel(params: {
  model: string;
  prompt: string;
  aspectRatio: string;
}): Promise<{ base64Data: string; mimeType: string }> {
  const ai = getGenAIClient();

  const imageConfig: { aspectRatio: string; imageSize?: string } = {
    aspectRatio: params.aspectRatio,
  };
  if (params.model === AI_MODELS.imageStudio) {
    imageConfig.imageSize = "2K";
  }

  const response = await ai.models.generateContent({
    model: params.model,
    contents: params.prompt,
    config: {
      responseModalities: ["IMAGE"],
      imageConfig,
    },
  });

  const candidates = response.candidates ?? [];
  for (const candidate of candidates) {
    const parts = candidate.content?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        return {
          base64Data: part.inlineData.data,
          mimeType: part.inlineData.mimeType || "image/png",
        };
      }
    }
  }

  throw new Error(`Model ${params.model} did not return image bytes.`);
}

export async function generateVisualForPost(
  params: GenerateVisualParams
): Promise<GenerateVisualResult> {
  const chosenModel = params.model || AI_MODELS.imageDefault;
  const finalPrompt = buildFinalVisualPrompt(params);

  const cloudflareReady = isCloudflareImageConfigured();

  // Build ordered model attempts: prioritize Cloudflare FLUX when selected/default & configured
  const modelAttempts: string[] = [];
  if (chosenModel === AI_MODELS.imageDefault && cloudflareReady) {
    modelAttempts.push(
      AI_MODELS.imageDefault,
      AI_MODELS.imageNanoBanana,
      AI_MODELS.imageFast
    );
  } else {
    modelAttempts.push(chosenModel);
    if (cloudflareReady && chosenModel !== AI_MODELS.imageDefault) {
      modelAttempts.push(AI_MODELS.imageDefault);
    }
    if (!modelAttempts.includes(AI_MODELS.imageNanoBanana)) {
      modelAttempts.push(AI_MODELS.imageNanoBanana);
    }
  }

  const ratioAttempts =
    params.aspectRatio === "4:5" ? ["4:5", "3:4"] : [params.aspectRatio];

  let lastError: unknown;

  for (const model of modelAttempts) {
    if (model === AI_MODELS.imageDefault) {
      if (!cloudflareReady) continue;
      try {
        const { base64Data, mimeType } = await callCloudflareFluxModel(finalPrompt);
        const stored = await saveGeneratedImage({
          base64Data,
          mimeType,
          prefix: "postlok",
        });

        return {
          imageUrl: stored.url,
          finalPrompt,
          modelUsed: "cloudflare-flux-1-schnell",
          storageProvider: stored.provider,
        };
      } catch (err) {
        lastError = err;
      }
      continue;
    }

    for (const ratio of ratioAttempts) {
      try {
        const { base64Data, mimeType } = await callGeminiImageModel({
          model,
          prompt: finalPrompt,
          aspectRatio: ratio,
        });

        const stored = await saveGeneratedImage({
          base64Data,
          mimeType,
          prefix: "postlok",
        });

        return {
          imageUrl: stored.url,
          finalPrompt,
          modelUsed: model,
          storageProvider: stored.provider,
        };
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Failed to generate visual with Cloudflare FLUX / Gemini engine.");
}

/**
 * Automatically generates 4-5 vertical 9:16 Reels storyboard images using
 * Cloudflare Workers AI FLUX.1 Schnell (in batches of 2 with Gemini fallback)
 * so every scene in the video has its own unique bespoke frame.
 */
export async function generateStoryboardVisuals(params: {
  scenes: VideoSceneDTO[];
  imageStyle: ImageStyle;
  aspectRatio?: AspectRatio;
  model?: ImageModelId;
  hookContext?: string;
  onSceneProgress?: (
    completedCount: number,
    totalCount: number,
    sceneNumber: number,
    warning?: string
  ) => void;
}): Promise<{
  scenes: VideoSceneDTO[];
  modelUsed: string;
  warnings: string[];
}> {
  const ratio: AspectRatio = params.aspectRatio || "9:16";
  const targetScenes = params.scenes.slice(0, MAX_VIDEO_SCENE_COUNT);
  const resolvedScenes: VideoSceneDTO[] = new Array(targetScenes.length);
  const warnings: string[] = [];
  let primaryModelUsed: string = params.model || AI_MODELS.imageDefault;
  let completedCount = 0;

  const SCENE_SHOT_CUES = [
    "85mm close-up hook, rim light",
    "24mm wide environmental scene",
    "Minimalist studio conceptual macro",
    "Dynamic over-the-shoulder action",
    "Low-angle high-contrast silhouette",
    "Overhead editorial flatlay light",
    "Fluid motion parallax wide frame",
    "Moody atmospheric backlit portrait",
    "Golden-hour uplifting hero shot",
  ];

  for (let i = 0; i < targetScenes.length; i += 2) {
    const batch = targetScenes.slice(i, i + 2);
    await Promise.all(
      batch.map(async (scene, offset) => {
        const idx = i + offset;
        const shotCue = SCENE_SHOT_CUES[idx % SCENE_SHOT_CUES.length];
        try {
          const visual = await generateVisualForPost({
            imagePrompt: `${shotCue}: ${scene.imagePrompt}`,
            imageStyle: params.imageStyle,
            aspectRatio: ratio,
            model: params.model || AI_MODELS.imageDefault,
            hookContext: idx === 0 ? params.hookContext : scene.caption,
          });
          primaryModelUsed = visual.modelUsed;
          resolvedScenes[idx] = {
            ...scene,
            imageUrl: visual.imageUrl,
          };
          completedCount += 1;
          params.onSceneProgress?.(
            completedCount,
            targetScenes.length,
            scene.sceneNumber || idx + 1
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Scene render failed";
          warnings.push(`Scene ${scene.sceneNumber}: ${msg}`);
          resolvedScenes[idx] = { ...scene };
          completedCount += 1;
          params.onSceneProgress?.(
            completedCount,
            targetScenes.length,
            scene.sceneNumber || idx + 1,
            msg
          );
        }
      })
    );
  }

  // Fill any single failed scene image from the nearest successful scene so video never gaps
  const firstGoodUrl = resolvedScenes.find((s) => s?.imageUrl)?.imageUrl || "";
  for (let i = 0; i < resolvedScenes.length; i += 1) {
    if (!resolvedScenes[i].imageUrl && firstGoodUrl) {
      resolvedScenes[i].imageUrl = firstGoodUrl;
    }
  }

  return {
    scenes: resolvedScenes,
    modelUsed: primaryModelUsed,
    warnings,
  };
}
