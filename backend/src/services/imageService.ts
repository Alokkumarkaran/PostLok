import { Client } from "@gradio/client";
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

const imageModelCooldowns = new Map<string, number>();

function isImageModelPaused(model: string): boolean {
  const until = imageModelCooldowns.get(model);
  if (!until) return false;
  if (until <= Date.now()) {
    imageModelCooldowns.delete(model);
    return false;
  }
  return true;
}

function pauseImageModelOnError(model: string, err: unknown) {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  if (
    msg.includes("4006") ||
    msg.includes("daily free allocation") ||
    msg.includes("limit: 0") ||
    msg.includes("limit\":0")
  ) {
    imageModelCooldowns.set(model, Date.now() + 6 * 60 * 60 * 1000);
  } else if (msg.includes("404") || msg.includes("not found")) {
    imageModelCooldowns.set(model, Date.now() + 60 * 60 * 1000);
  } else if (msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted")) {
    imageModelCooldowns.set(model, Date.now() + 10 * 60 * 1000);
  } else if (msg.includes("timed out") || msg.includes("timeout")) {
    imageModelCooldowns.set(model, Date.now() + 45 * 1000);
  }
}

function getDimensionsForAspectRatio(ratio: AspectRatio): { width: number; height: number } {
  switch (ratio) {
    case "9:16":
      return { width: 720, height: 1280 };
    case "4:5":
      return { width: 768, height: 960 };
    case "16:9":
      return { width: 1280, height: 720 };
    default:
      return { width: 1024, height: 1024 };
  }
}

async function callPollinationsFluxModel(
  prompt: string,
  aspectRatio: AspectRatio
): Promise<{ base64Data: string; mimeType: string }> {
  const { width, height } = getDimensionsForAspectRatio(aspectRatio);
  const seed = Math.floor(Math.random() * 999999);
  const shortPrompt = prompt.trim().slice(0, 480);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(
    shortPrompt
  )}?width=${width}&height=${height}&nologo=true&model=flux&seed=${seed}`;

  const res = await fetch(url, {
    headers: { Accept: "image/*" },
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) {
    throw new Error(`Pollinations AI HTTP ${res.status}`);
  }
  const ctype = (res.headers.get("content-type") || "").toLowerCase();
  if (!ctype.startsWith("image/")) {
    throw new Error(`Pollinations AI returned non-image (${ctype || "unknown"})`);
  }
  const arr = await res.arrayBuffer();
  if (!arr || arr.byteLength < 2048) {
    throw new Error(`Pollinations AI returned empty image (${arr?.byteLength ?? 0} bytes)`);
  }
  return {
    base64Data: Buffer.from(arr).toString("base64"),
    mimeType: ctype.split(";")[0] || "image/jpeg",
  };
}

async function callHfFluxSpaceModel(
  prompt: string,
  aspectRatio: AspectRatio
): Promise<{ base64Data: string; mimeType: string }> {
  const { width, height } = getDimensionsForAspectRatio(aspectRatio);
  const hfToken = process.env.HF_TOKEN?.trim() || undefined;
  const connectOpts = hfToken ? { hf_token: hfToken as `hf_${string}` } : undefined;
  const client = await Promise.race([
    Client.connect("black-forest-labs/FLUX.1-schnell", connectOpts),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("HF FLUX connect timed out")), 20_000)
    ),
  ]);

  const pred = await Promise.race([
    client.predict("/infer", {
      prompt: prompt.trim().slice(0, 500),
      seed: 0,
      randomize_seed: true,
      width,
      height,
      num_inference_steps: 4,
    }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("HF FLUX infer timed out")), 45_000)
    ),
  ]);

  const rawData = (pred as { data?: unknown[] })?.data;
  const first = Array.isArray(rawData) ? (rawData[0] as { url?: string } | string | undefined) : undefined;
  const imgUrl =
    typeof first === "string" ? first : first && typeof first.url === "string" ? first.url : "";
  if (!imgUrl) {
    throw new Error("HF FLUX Space returned no image URL.");
  }

  const dlRes = await fetch(imgUrl, {
    headers: hfToken ? { Authorization: `Bearer ${hfToken}` } : {},
    signal: AbortSignal.timeout(20_000),
  });
  if (!dlRes.ok) {
    throw new Error(`HF FLUX image download HTTP ${dlRes.status}`);
  }
  const ctype = (dlRes.headers.get("content-type") || "").toLowerCase();
  const arr = await dlRes.arrayBuffer();
  if (!arr || arr.byteLength < 2048) {
    throw new Error("HF FLUX Space returned empty image.");
  }
  return {
    base64Data: Buffer.from(arr).toString("base64"),
    mimeType: ctype.startsWith("image/") ? ctype.split(";")[0] : "image/webp",
  };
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

  const response = await new Promise<Awaited<ReturnType<typeof ai.models.generateContent>>>(
    (resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Gemini image ${params.model} timed out after 40s`)),
        40_000
      );
      ai.models
        .generateContent({
          model: params.model,
          contents: params.prompt,
          config: {
            responseModalities: ["IMAGE"],
            imageConfig,
          },
        })
        .then(
          (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          }
        );
    }
  );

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

  // Build ordered model attempts:
  // Cloudflare FLUX -> Free Pollinations FLUX -> Free HF FLUX Space -> Gemini Image fallbacks
  const POLLINATIONS_ID = "pollinations-flux-free";
  const HF_FLUX_ID = "hf-flux-schnell-free";
  const modelAttempts: string[] = [];
  if (chosenModel === AI_MODELS.imageDefault) {
    if (cloudflareReady) modelAttempts.push(AI_MODELS.imageDefault);
    modelAttempts.push(
      POLLINATIONS_ID,
      HF_FLUX_ID,
      AI_MODELS.imageNanoBanana,
      AI_MODELS.imageFast
    );
  } else {
    modelAttempts.push(chosenModel);
    if (cloudflareReady) {
      modelAttempts.push(AI_MODELS.imageDefault);
    }
    modelAttempts.push(POLLINATIONS_ID, HF_FLUX_ID);
    if (!modelAttempts.includes(AI_MODELS.imageNanoBanana)) {
      modelAttempts.push(AI_MODELS.imageNanoBanana);
    }
  }

  const ratioAttempts =
    params.aspectRatio === "4:5" ? ["4:5", "3:4"] : [params.aspectRatio];

  let lastError: unknown;

  const healthyAttempts = modelAttempts.filter((m) => !isImageModelPaused(m));
  const orderedAttempts = healthyAttempts.length > 0 ? healthyAttempts : modelAttempts;

  for (const model of orderedAttempts) {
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
        pauseImageModelOnError(model, err);
        console.warn(
          `[Image] Cloudflare FLUX failed (${err instanceof Error ? err.message.slice(0, 120) : "error"}) -> falling back to free FLUX.`
        );
        lastError = err;
      }
      continue;
    }

    if (model === POLLINATIONS_ID) {
      try {
        const { base64Data, mimeType } = await callPollinationsFluxModel(
          finalPrompt,
          params.aspectRatio
        );
        const stored = await saveGeneratedImage({
          base64Data,
          mimeType,
          prefix: "postlok",
        });
        return {
          imageUrl: stored.url,
          finalPrompt,
          modelUsed: POLLINATIONS_ID,
          storageProvider: stored.provider,
        };
      } catch (err) {
        pauseImageModelOnError(model, err);
        console.warn(
          `[Image] Pollinations FLUX failed (${err instanceof Error ? err.message.slice(0, 120) : "error"}) -> trying HF FLUX.`
        );
        lastError = err;
      }
      continue;
    }

    if (model === HF_FLUX_ID) {
      try {
        const { base64Data, mimeType } = await callHfFluxSpaceModel(
          finalPrompt,
          params.aspectRatio
        );
        const stored = await saveGeneratedImage({
          base64Data,
          mimeType,
          prefix: "postlok",
        });
        return {
          imageUrl: stored.url,
          finalPrompt,
          modelUsed: HF_FLUX_ID,
          storageProvider: stored.provider,
        };
      } catch (err) {
        pauseImageModelOnError(model, err);
        console.warn(
          `[Image] HF FLUX Space failed (${err instanceof Error ? err.message.slice(0, 120) : "error"}).`
        );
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
        pauseImageModelOnError(model, err);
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

  // Strictly sequential one-by-one generation with gentle pacing to avoid 429 quota spikes
  // and deliver consistent, high-quality visuals for every scene in both Studio & Automation.
  for (let idx = 0; idx < targetScenes.length; idx += 1) {
    const scene = targetScenes[idx];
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
    if (idx < targetScenes.length - 1) {
      await new Promise((r) => setTimeout(r, 500));
    }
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
