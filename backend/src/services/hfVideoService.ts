import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client, handle_file } from "@gradio/client";
import { resolvePublicFilePath } from "../config/paths";
import type { VideoSceneDTO } from "../shared/types";
import { saveGeneratedVideo } from "./storageService";

export interface HfVideoClipResult {
  ok: boolean;
  sceneIndex: number;
  videoClipUrl?: string;
  provider?: string;
  skippedReason?: string;
}

interface HfSpaceSpec {
  id: string;
  kind: "wan21" | "ltx";
}

interface SpaceCooldownEntry {
  until: number;
  reason: string;
}

const DEFAULT_SPACES: HfSpaceSpec[] = [
  { id: "multimodalart/wan2-1-fast", kind: "wan21" },
  { id: "Lightricks/ltx-video-distilled", kind: "ltx" },
];

const spaceCooldowns = new Map<string, SpaceCooldownEntry>();

function isSpaceCoolingDown(spaceId: string): SpaceCooldownEntry | null {
  const entry = spaceCooldowns.get(spaceId);
  if (!entry) return null;
  if (entry.until <= Date.now()) {
    spaceCooldowns.delete(spaceId);
    return null;
  }
  return entry;
}

function recordSpaceFailure(spaceId: string, err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || "Unknown error");
  const low = raw.toLowerCase();

  let cooldownMs = 10 * 60 * 1000;
  let reason = "Space unavailable";

  if (
    low.includes("quota") ||
    low.includes("zerogpu") ||
    low.includes("exceeded") ||
    low.includes("429") ||
    low.includes("rate limit")
  ) {
    cooldownMs = 30 * 60 * 1000;
    reason = "ZeroGPU quota reached (100%)";
  } else if (low.includes("timeout") || low.includes("timed out")) {
    cooldownMs = 4 * 60 * 1000;
    reason = "Space queue timed out";
  } else if (low.includes("sleeping") || low.includes("paused") || low.includes("building")) {
    cooldownMs = 15 * 60 * 1000;
    reason = "Space sleeping/building";
  }

  spaceCooldowns.set(spaceId, {
    until: Date.now() + cooldownMs,
    reason,
  });
  return `${reason}: ${raw.slice(0, 110)}`;
}

export function isHfVideoEnabled(): boolean {
  const flag = (process.env.HF_VIDEO_ENABLED || "1").trim().toLowerCase();
  return flag !== "0" && flag !== "false" && flag !== "off";
}

export function getHfVideoSpaceStatus() {
  const now = Date.now();
  const customSpace = process.env.HF_VIDEO_SPACE_ID?.trim();
  const activeSpaces = customSpace
    ? [customSpace, ...DEFAULT_SPACES.map((s) => s.id)]
    : DEFAULT_SPACES.map((s) => s.id);

  return {
    enabled: isHfVideoEnabled(),
    tokenConfigured: Boolean(process.env.HF_TOKEN?.trim()),
    spaces: Array.from(new Set(activeSpaces)).map((id) => {
      const cd = spaceCooldowns.get(id);
      const cooling = Boolean(cd && cd.until > now);
      return {
        id,
        status: cooling ? "cooldown" : "ready",
        ...(cooling && cd
          ? { reason: cd.reason, retryInSec: Math.ceil((cd.until - now) / 1000) }
          : {}),
      };
    }),
  };
}

/**
 * Chooses the highest-impact scene to upgrade with real AI motion video.
 * Defaults to Scene 2 (index 1 — right after the opening hook, where retention drops most).
 */
export function pickBestImpactSceneIndex(scenes: VideoSceneDTO[]): number {
  const validIndices = scenes
    .map((sc, idx) => (sc.imageUrl ? idx : -1))
    .filter((idx) => idx >= 0);

  if (validIndices.length === 0) return -1;
  if (validIndices.includes(1)) return 1; // Scene 2: maximum retention lift!
  return validIndices[0];
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)),
      ms
    );
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function resolveImageToTempFile(
  imageUrl: string,
  tempDir: string
): Promise<string | null> {
  const dest = path.join(tempDir, "hf_input.jpg");
  try {
    if (imageUrl.startsWith("/")) {
      const abs = resolvePublicFilePath(imageUrl);
      if (fsSync.existsSync(abs)) {
        await fs.copyFile(abs, dest);
        return dest;
      }
      return null;
    }
    if (imageUrl.startsWith("data:")) {
      const comma = imageUrl.indexOf(",");
      if (comma === -1) return null;
      await fs.writeFile(dest, Buffer.from(imageUrl.slice(comma + 1), "base64"));
      return dest;
    }
    const res = await fetch(imageUrl, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    if (!arr || arr.byteLength < 1000) return null;
    await fs.writeFile(dest, Buffer.from(arr));
    return dest;
  } catch {
    return null;
  }
}

function extractVideoUrlFromGradioData(data: unknown): string | null {
  if (!data) return null;
  if (typeof data === "string") {
    return /^https?:\/\//i.test(data) ? data : null;
  }
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = extractVideoUrlFromGradioData(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof data === "object") {
    const rec = data as Record<string, unknown>;
    if (typeof rec.url === "string" && /^https?:\/\//i.test(rec.url)) {
      return rec.url;
    }
    if (rec.video) {
      const nested = extractVideoUrlFromGradioData(rec.video);
      if (nested) return nested;
    }
  }
  return null;
}

function buildMotionPrompt(scene: VideoSceneDTO, hookContext?: string): string {
  const cue = (scene.motionCue || "smooth cinematic camera push-in").trim();
  const base = (scene.imagePrompt || hookContext || "cinematic scene").trim();
  return `${base}. Smooth realistic AI motion, ${cue}, natural subject movement, dramatic depth, crisp vertical 9:16 social video, zero text, no watermark.`
    .replace(/\s+/g, " ")
    .slice(0, 320);
}

async function invokeSpace(params: {
  spec: HfSpaceSpec;
  imagePath: string;
  prompt: string;
  hfToken?: string;
}): Promise<string> {
  const connectOpts = params.hfToken ? { hf_token: params.hfToken as `hf_${string}` } : undefined;
  const client = await withTimeout(
    Client.connect(params.spec.id, connectOpts),
    20_000,
    `HF connect ${params.spec.id}`
  );

  const fileObj = handle_file(params.imagePath);
  const negativePrompt =
    "static, frozen, blurry, distorted, jittery, low quality, text, watermark, logo, bad anatomy, overexposed";

  const prediction =
    params.spec.kind === "wan21"
      ? await withTimeout(
          client.predict("/generate_video", {
            input_image: fileObj,
            prompt: params.prompt,
            height: 832,
            width: 480,
            negative_prompt: negativePrompt,
            duration_seconds: 2.5,
            guidance_scale: 1,
            steps: 4,
            seed: 42,
            randomize_seed: true,
          }),
          70_000,
          `HF Wan2.1 ${params.spec.id}`
        )
      : await withTimeout(
          client.predict("/image_to_video", {
            prompt: params.prompt,
            negative_prompt: negativePrompt,
            input_image_filepath: fileObj,
            input_video_filepath: null,
            height_ui: 704,
            width_ui: 512,
            mode: "image-to-video",
            duration_ui: 2,
            ui_frames_to_use: 9,
            seed_ui: 42,
            randomize_seed: true,
            ui_guidance_scale: 1,
            improve_texture_flag: true,
          }),
          70_000,
          `HF LTX ${params.spec.id}`
        );

  const url = extractVideoUrlFromGradioData((prediction as { data?: unknown })?.data);
  if (!url) {
    throw new Error(`Space ${params.spec.id} completed but returned no video URL.`);
  }
  return url;
}

/**
 * Generates ONE high-impact animated AI video clip using public Hugging Face Spaces
 * via @gradio/client. Strictly non-fatal: on quota exhaustion (100%), queue timeouts,
 * or offline spaces, it trips a cooldown and gracefully falls back so Reels always render.
 */
export async function generateOneImpactAiVideoClip(params: {
  postId?: string;
  scenes: VideoSceneDTO[];
  hookContext?: string;
  onStatus?: (message: string) => void;
}): Promise<HfVideoClipResult> {
  if (!isHfVideoEnabled()) {
    return { ok: false, sceneIndex: -1, skippedReason: "HF_VIDEO_ENABLED=0" };
  }

  const targetIdx = pickBestImpactSceneIndex(params.scenes);
  if (targetIdx < 0) {
    return { ok: false, sceneIndex: -1, skippedReason: "No valid scene image available" };
  }

  const scene = params.scenes[targetIdx];
  if (scene.videoClipUrl) {
    return {
      ok: true,
      sceneIndex: targetIdx,
      videoClipUrl: scene.videoClipUrl,
      provider: scene.videoClipProvider || "cached-hf-clip",
    };
  }

  const customId = process.env.HF_VIDEO_SPACE_ID?.trim();
  const spaces: HfSpaceSpec[] = customId
    ? [{ id: customId, kind: customId.toLowerCase().includes("ltx") ? "ltx" : "wan21" }, ...DEFAULT_SPACES]
    : DEFAULT_SPACES;

  const uniqueSpaces = spaces.filter(
    (s, i, arr) => arr.findIndex((x) => x.id === s.id) === i
  );
  const availableSpaces = uniqueSpaces.filter((s) => !isSpaceCoolingDown(s.id));

  if (availableSpaces.length === 0) {
    const firstCd = isSpaceCoolingDown(uniqueSpaces[0].id);
    return {
      ok: false,
      sceneIndex: targetIdx,
      skippedReason: firstCd
        ? `${firstCd.reason} — using enhanced FFmpeg animation.`
        : "All HF video spaces cooling down — using enhanced FFmpeg animation.",
    };
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "postlok-hfvid-"));
  try {
    const imagePath = await resolveImageToTempFile(scene.imageUrl || "", tempDir);
    if (!imagePath) {
      return {
        ok: false,
        sceneIndex: targetIdx,
        skippedReason: "Could not read target scene image for HF animation.",
      };
    }

    const prompt = buildMotionPrompt(scene, params.hookContext);
    const hfToken = process.env.HF_TOKEN?.trim() || undefined;
    let lastReason = "HF video Space unavailable";

    for (const spec of availableSpaces) {
      try {
        params.onStatus?.(
          `Animating high-impact Scene ${targetIdx + 1} via HF Space (${spec.id})...`
        );
        const remoteVideoUrl = await invokeSpace({
          spec,
          imagePath,
          prompt,
          hfToken,
        });

        const downloadHeaders: Record<string, string> = hfToken
          ? { Authorization: `Bearer ${hfToken}` }
          : {};
        const dlRes = await fetch(remoteVideoUrl, {
          headers: downloadHeaders,
          signal: AbortSignal.timeout(25_000),
        });
        if (!dlRes.ok) {
          throw new Error(`Video download HTTP ${dlRes.status}`);
        }
        const buf = Buffer.from(await dlRes.arrayBuffer());
        if (buf.byteLength < 10_000) {
          throw new Error(`Downloaded video too small (${buf.byteLength} bytes)`);
        }

        const stored = await saveGeneratedVideo({
          buffer: buf,
          prefix: params.postId ? `hfclip-${params.postId.slice(-6)}` : "hfclip",
        });
        spaceCooldowns.delete(spec.id);
        console.log(
          `[HF Video] Scene ${targetIdx + 1} animated via ${spec.id} (${buf.byteLength} bytes)`
        );
        return {
          ok: true,
          sceneIndex: targetIdx,
          videoClipUrl: stored.url,
          provider: spec.id,
        };
      } catch (err) {
        lastReason = recordSpaceFailure(spec.id, err);
        console.warn(`[HF Video] ${spec.id} skipped -> ${lastReason}`);
        params.onStatus?.(
          `HF Space (${spec.id}) skipped (${lastReason.slice(0, 70)}) — checking fallback...`
        );
      }
    }

    return {
      ok: false,
      sceneIndex: targetIdx,
      skippedReason: `${lastReason} — using enhanced FFmpeg animation.`,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
