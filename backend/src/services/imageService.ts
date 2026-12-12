import {
  AI_MODELS,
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
      return "Modern magazine editorial photography, 35mm lens, shallow depth of field, authentic human texture, dramatic natural rim light";
    case "Bold Minimalist Quote Card":
      return "Clean minimalist dark obsidian aesthetic, geometric focal centerpiece, sleek modern studio backdrop, generous negative space";
    case "Clean Visual Metaphor / Infographic":
      return "Clever minimalist conceptual visual metaphor, crisp 3D object contrast on matte studio surface, ultra-clean composition";
    case "Cinematic Storytelling":
      return "Atmospheric cinematic film still, warm golden hour vs deep shadow contrast, emotional storytelling framing, anamorphic depth";
    case "Modern Flat Illustration":
      return "Modern sleek vector editorial illustration, bold refined color palette, clean shapes, high-contrast contemporary tech/lifestyle art";
  }
}

function getRatioFramingHint(ratio: AspectRatio): string {
  switch (ratio) {
    case "4:5":
      return "vertical 4:5 mobile social feed portrait framing, strong central focal point";
    case "9:16":
      return "tall 9:16 vertical story framing";
    case "16:9":
      return "wide 16:9 horizontal cinematic framing";
    default:
      return "balanced 1:1 square social feed framing";
  }
}

function buildFinalVisualPrompt(params: GenerateVisualParams): string {
  const styleCue = getStyleArtDirection(params.imageStyle);
  const framingCue = getRatioFramingHint(params.aspectRatio);

  const parts = [
    `${styleCue}.`,
    `Core scene: ${params.imagePrompt.trim()}.`,
    params.tweakInstruction?.trim()
      ? `Art-direction adjustment: ${params.tweakInstruction.trim()}.`
      : "",
    params.hookContext && params.imageStyle === "Bold Minimalist Quote Card"
      ? `Inspired by the emotional mood of: "${params.hookContext.slice(0, 80)}".`
      : "",
    `Composition: ${framingCue}, scroll-stopping visual contrast, modern aesthetic, zero clutter, no watermarks, no deformed hands, no blurry text.`,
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
          prefix: "pulsecraft",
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
          prefix: "pulsecraft",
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
}): Promise<{
  scenes: VideoSceneDTO[];
  modelUsed: string;
  warnings: string[];
}> {
  const ratio: AspectRatio = params.aspectRatio || "9:16";
  const targetScenes = params.scenes.slice(0, 5);
  const resolvedScenes: VideoSceneDTO[] = new Array(targetScenes.length);
  const warnings: string[] = [];
  let primaryModelUsed: string = params.model || AI_MODELS.imageDefault;

  const SCENE_SHOT_CUES = [
    "Extreme close-up 85mm shallow-DOF opening hook frame, moody dramatic rim light",
    "Wide 24mm candid environmental scene capturing real human context and tension",
    "High-contrast minimalist studio conceptual macro metaphor, clean uncluttered dark surface",
    "Over-the-shoulder dynamic action mid-shot bathed in warm creative light",
    "Golden-hour uplifting wide hero portrait radiating clarity, confidence, and resolution",
  ];

  for (let i = 0; i < targetScenes.length; i += 2) {
    const batch = targetScenes.slice(i, i + 2);
    await Promise.all(
      batch.map(async (scene, offset) => {
        const idx = i + offset;
        const shotCue = SCENE_SHOT_CUES[idx % SCENE_SHOT_CUES.length];
        try {
          const visual = await generateVisualForPost({
            imagePrompt: `${shotCue}. Distinct scene ${idx + 1} of 5: ${scene.imagePrompt}`,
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
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Scene render failed";
          warnings.push(`Scene ${scene.sceneNumber}: ${msg}`);
          resolvedScenes[idx] = { ...scene };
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
