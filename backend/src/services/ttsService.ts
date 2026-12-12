import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { ContentLanguage } from "../shared/constants";
import type { VideoSceneDTO } from "../shared/types";

function cleanSpokenText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, "")
    .replace(/#[a-zA-Z0-9_\u0900-\u097F]+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitIntoTtsChunks(text: string, maxLen = 165): string[] {
  if (text.length <= maxLen) return [text];
  const words = text.split(/\s+/);
  const chunks: string[] = [];
  let current = "";
  for (const w of words) {
    const next = current ? `${current} ${w}` : w;
    if (next.length <= maxLen) {
      current = next;
    } else {
      if (current) chunks.push(current);
      current = w;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function resolveNeuralVoiceCandidates(language: ContentLanguage | string): string[] {
  if (language === "Hindi") {
    return ["hi-IN-MadhurNeural", "hi-IN-SwaraNeural"];
  }
  if (language === "Hinglish") {
    return ["en-IN-NeerjaNeural", "hi-IN-SwaraNeural"];
  }
  return ["en-US-AndrewMultilingualNeural", "en-US-AvaMultilingualNeural"];
}

function resolveTtsLangCode(language: ContentLanguage | string): string {
  if (language === "Hindi" || language === "Hinglish") return "hi";
  return "en";
}

async function synthesizeWithEdgeNeural(
  text: string,
  language: ContentLanguage | string
): Promise<Buffer | undefined> {
  const voices = resolveNeuralVoiceCandidates(language);
  const rate = language === "Hindi" ? "+3%" : "+4%";

  for (const voice of voices) {
    const tts = new MsEdgeTTS();
    try {
      await Promise.race([
        tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Edge TTS metadata timeout")), 7000)
        ),
      ]);

      const { audioStream } = tts.toStream(text, { rate });
      const chunks: Buffer[] = [];

      const buffer = await new Promise<Buffer>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Edge TTS stream timeout")),
          12000
        );
        audioStream.on("data", (chunk: Buffer) => chunks.push(chunk));
        audioStream.on("end", () => {
          clearTimeout(timer);
          resolve(Buffer.concat(chunks));
        });
        audioStream.on("error", (err: Error) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      if (buffer.byteLength > 256) {
        return buffer;
      }
    } catch {
      // Try next neural voice or fall back cleanly
    } finally {
      try {
        tts.close();
      } catch {
        // ignore socket close cleanup error
      }
    }
  }

  return undefined;
}

async function synthesizeWithGoogleFallback(
  text: string,
  language: ContentLanguage | string
): Promise<Buffer | undefined> {
  const tl = resolveTtsLangCode(language);
  const chunks = splitIntoTtsChunks(text);
  const buffers: Buffer[] = [];

  for (const chunk of chunks) {
    try {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(tl)}&client=tw-ob&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Referer: "https://translate.google.com/",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return undefined;
      const arr = await res.arrayBuffer();
      if (!arr || arr.byteLength === 0) return undefined;
      buffers.push(Buffer.from(arr));
    } catch {
      return undefined;
    }
  }

  if (buffers.length === 0) return undefined;
  return Buffer.concat(buffers);
}

/**
 * Synthesizes warm, natural human-sounding MP3 voiceover audio using
 * Microsoft Neural HD Voices (`hi-IN-MadhurNeural`, `en-US-AndrewMultilingualNeural`, etc.),
 * falling back cleanly to Google Translate TTS if unreachable.
 */
export async function synthesizeVoiceoverClip(
  text: string,
  language: ContentLanguage | string
): Promise<string | undefined> {
  const cleaned = cleanSpokenText(text);
  if (!cleaned) return undefined;

  const neuralBuffer = await synthesizeWithEdgeNeural(cleaned, language);
  if (neuralBuffer) {
    return `data:audio/mpeg;base64,${neuralBuffer.toString("base64")}`;
  }

  const fallbackBuffer = await synthesizeWithGoogleFallback(cleaned, language);
  if (fallbackBuffer) {
    return `data:audio/mpeg;base64,${fallbackBuffer.toString("base64")}`;
  }

  return undefined;
}

/**
 * Generates synced human-tone MP3 voiceover clips for every scene in a 5-scene Reel storyboard.
 */
export async function synthesizeStoryboardVoiceovers(
  scenes: VideoSceneDTO[],
  language: ContentLanguage | string
): Promise<{ scenes: VideoSceneDTO[]; audioGeneratedCount: number }> {
  const result: VideoSceneDTO[] = new Array(scenes.length);
  let audioGeneratedCount = 0;

  for (let i = 0; i < scenes.length; i += 2) {
    const batch = scenes.slice(i, i + 2);
    await Promise.all(
      batch.map(async (scene, offset) => {
        const idx = i + offset;
        const spoken = scene.voiceoverLine?.trim() || scene.caption?.trim() || "";
        const audioDataUrl = await synthesizeVoiceoverClip(spoken, language);
        if (audioDataUrl) audioGeneratedCount += 1;
        result[idx] = {
          ...scene,
          voiceoverLine: spoken,
          audioDataUrl: audioDataUrl || scene.audioDataUrl,
        };
      })
    );
  }

  return { scenes: result, audioGeneratedCount };
}
