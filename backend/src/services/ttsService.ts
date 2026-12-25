import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { ContentLanguage, NarratorPitchPreset } from "../shared/constants";
import type { VideoSceneDTO } from "../shared/types";

export interface VoiceSynthesisOptions {
  narratorVoice?: string;
  narratorPitch?: NarratorPitchPreset;
  audioMood?: string;
  voiceSampleDataUrl?: string;
  skipLocalClone?: boolean;
}

export interface ContinuousNarrationSceneTiming {
  sceneIndex: number;
  startSec: number;
  endSec: number;
}

export interface ContinuousNarrationResult {
  audioBuffer: Buffer;
  voiceUsed: string;
  voiceFallbackReason?: string;
  leadTrimSec: number;
  totalAudioSec: number;
  sceneTimings: ContinuousNarrationSceneTiming[];
}

function cleanSpokenText(raw: string, language?: ContentLanguage | string): string {
  let cleaned = raw
    .replace(/https?:\/\/\S+/g, "")
    .replace(/#[a-zA-Z0-9_\u0900-\u097F]+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/\.{3,}/g, ", ")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s*:\s*/g, ", ")
    .replace(/[()[\]{}"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (language === "Hindi" || language === "Hinglish") {
    cleaned = cleaned.replace(/\s*\/\s*/g, " या ");
  } else {
    cleaned = cleaned.replace(/\s*\/\s*/g, " or ");
  }

  return cleaned
    .replace(/,{2,}/g, ",")
    .replace(/\s+,/g, ",")
    .replace(/([.!?।]){2,}/g, "$1")
    .trim();
}

function escapeSsmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Keeps text pure and free of synthetic <break> overrides so Microsoft Edge Neural
 * generates natural human coarticulation, breath rhythm, and uninterrupted flow.
 */
function buildNaturalSsmlText(text: string): string {
  return escapeSsmlText(text.replace(/\s+/g, " ").trim());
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

function detectContentVibe(
  text: string,
  audioMood?: string
): "bold" | "upbeat" | "calm" | "warm" {
  const combined = `${audioMood || ""} ${text}`.toLowerCase();
  if (
    /(authority|business|money|rule|discipline|truth|reality|leader|mistake|secret|warning|stop|पैसा|सच्चाई|असली|नियम|बिजनेस|करोड़|नुकसान|गलती|ख़तरनाक|अमीर|सफल|सीधी बात|सच|रुकिए|बंद करो)/.test(
      combined
    )
  ) {
    return "bold";
  }
  if (
    /(upbeat|hack|viral|fast|energy|growth|win|तेज|आसान|धमाका|तुरंत|कमाल)/.test(
      combined
    )
  ) {
    return "upbeat";
  }
  if (
    /(calm|focus|peace|mind|morning|habit|clarity|breathe|सुबह|शांति|फोकस|ध्यान|सुकून)/.test(
      combined
    )
  ) {
    return "calm";
  }
  return "warm";
}

function resolveNeuralVoiceCandidates(
  language: ContentLanguage | string,
  options?: VoiceSynthesisOptions,
  textSample = ""
): { voices: string[]; vibe: "bold" | "upbeat" | "calm" | "warm" } {
  const vibe = detectContentVibe(textSample, options?.audioMood);

  // Default to deep, bold, confident male neural voices for seamless human-like flow.
  // Users can still explicitly override to any voice inside Brand Voices.
  let defaults: string[];
  if (language === "Hindi") {
    defaults = [
      "hi-IN-MadhurNeural",
      "en-IN-PrabhatNeural",
      "en-US-AndrewMultilingualNeural",
      "hi-IN-SwaraNeural",
    ];
  } else if (language === "Hinglish") {
    defaults = [
      "en-IN-PrabhatNeural",
      "hi-IN-MadhurNeural",
      "en-US-AndrewMultilingualNeural",
      "en-US-BrianMultilingualNeural",
    ];
  } else {
    defaults =
      vibe === "calm"
        ? [
          "en-US-BrianMultilingualNeural",
          "en-US-AndrewMultilingualNeural",
          "en-IN-PrabhatNeural",
        ]
        : [
          "en-US-AndrewMultilingualNeural",
          "en-US-BrianMultilingualNeural",
          "en-IN-PrabhatNeural",
        ];
  }

  const cleanPref = options?.narratorVoice?.trim();
  const voices =
    cleanPref && cleanPref !== "auto"
      ? Array.from(new Set([cleanPref, ...defaults]))
      : defaults;
  return { voices, vibe };
}

function resolveProsodySettings(
  _language: ContentLanguage | string,
  pitchPreset?: NarratorPitchPreset,
  vibe: "bold" | "upbeat" | "calm" | "warm" = "bold"
): { pitch: string; rate: string; volume: string } {
  // Grounded, slightly deeper male pitch (-3Hz..-1Hz) removes bright AI thinness
  // while keeping natural human warmth and effortless forward flow.
  const pitch =
    pitchPreset === "energetic"
      ? "-1Hz"
      : pitchPreset === "natural"
        ? "-2Hz"
        : "-3Hz";

  const baseRate =
    pitchPreset === "energetic"
      ? 10
      : pitchPreset === "natural"
        ? 7
        : vibe === "upbeat"
          ? 8
          : vibe === "calm"
            ? 2
            : 4;

  const volume = pitchPreset === "energetic" ? "+7%" : "+6%";

  return {
    pitch,
    rate: `+${baseRate}%`,
    volume,
  };
}

/**
 * Wraps the ENTIRE narration script in a SINGLE continuous <prosody> envelope
 * with ZERO mid-script <prosody> resets or artificial <break> tags so the neural
 * voice speaks smoothly from start to finish like a real human host.
 */
function buildSingleFlowSsml(params: {
  voice: string;
  fullScript: string;
  language: ContentLanguage | string;
  pitchPreset?: NarratorPitchPreset;
  vibe: "bold" | "upbeat" | "calm" | "warm";
}): string {
  const voiceLangMatch = /\b[a-z]{2,}-[A-Z]{2}\b/.exec(params.voice);
  const xmlLang = voiceLangMatch ? voiceLangMatch[0] : "hi-IN";
  const prosody = resolveProsodySettings(
    params.language,
    params.pitchPreset,
    params.vibe
  );
  const inner = buildNaturalSsmlText(params.fullScript);
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${xmlLang}"><voice name="${params.voice}"><prosody pitch="${prosody.pitch}" rate="${prosody.rate}" volume="${prosody.volume}">${inner}</prosody></voice></speak>`;
}

function resolveTtsLangCode(language: ContentLanguage | string): string {
  if (language === "Hindi" || language === "Hinglish") return "hi";
  return "en";
}

/**
 * Optional 100% free self-hosted voice-cloning adapter (e.g., local F5-TTS, IndicF5,
 * XTTS-v2, or Kokoro server configured via LOCAL_TTS_URL).
 */
async function synthesizeWithLocalCloneServer(
  text: string,
  language: ContentLanguage | string,
  options?: VoiceSynthesisOptions
): Promise<{ dataUrl?: string; error?: string }> {
  if (options?.skipLocalClone) return {};
  const rawEndpoint = process.env.LOCAL_TTS_URL?.trim();
  if (!rawEndpoint) return {};

  // Accept either ".../tts" or base URL "https://xxx.trycloudflare.com"
  const normalizedBase = rawEndpoint.replace(/\/+$/, "");
  const endpoint = /\/tts$/i.test(normalizedBase)
    ? normalizedBase
    : `${normalizedBase}/tts`;
  const healthUrl = endpoint.replace(/\/tts$/i, "/health");
  const localToken = process.env.LOCAL_TTS_TOKEN?.trim() || "";
  const authHeaders: Record<string, string> = localToken
    ? { Authorization: `Bearer ${localToken}` }
    : {};

  // Quick 4s health check so offline/closed Colab tunnels fall back cleanly without hanging
  try {
    const hRes = await fetch(healthUrl, {
      headers: authHeaders,
      signal: AbortSignal.timeout(4000),
    });
    if (!hRes.ok) {
      return { error: `Voice-clone health check failed (HTTP ${hRes.status})` };
    }
    const hJson = (await hRes.json().catch(() => ({}))) as { loaded?: boolean };
    if (hJson.loaded === false) {
      const msg =
        "Voice-clone server is still loading XTTS-v2 into memory. Wait until 'Model loaded and ready' appears, then retry.";
      console.warn(`[TTS] ${msg}`);
      return { error: msg };
    }
  } catch (hErr) {
    return {
      error: `Voice-clone server unreachable at ${healthUrl} (${hErr instanceof Error ? hErr.message : "offline"})`,
    };
  }

  let referenceAudioBase64: string | undefined;
  let referenceAudioMime: string | undefined;
  const sampleUrl = options?.voiceSampleDataUrl?.trim();
  if (sampleUrl) {
    const m = sampleUrl.match(/^data:([^;]+);base64,(.+)$/s);
    if (m) {
      referenceAudioMime = m[1];
      referenceAudioBase64 = m[2];
    }
  }

  try {
    const t0 = Date.now();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders,
      },
      body: JSON.stringify({
        text,
        language,
        voice: options?.narratorVoice || "auto",
        pitch: options?.narratorPitch || "warm",
        audioMood: options?.audioMood || "Warm Storytelling",
        ...(sampleUrl ? { referenceAudioDataUrl: sampleUrl } : {}),
        ...(referenceAudioBase64 ? { referenceAudioBase64, referenceAudioMime } : {}),
      }),
      signal: AbortSignal.timeout(210000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      const msg = `Voice-clone HTTP ${res.status}: ${errBody.slice(0, 140) || res.statusText}`;
      console.warn(`[TTS] ${msg}`);
      return { error: msg };
    }
    const ctype = (res.headers.get("content-type") || "").toLowerCase();

    if (ctype.includes("application/json")) {
      const json = (await res.json()) as {
        audioDataUrl?: string;
        audioBase64?: string;
        mimeType?: string;
      };
      if (json.audioDataUrl) {
        console.log(`[TTS] Local voice-clone SUCCESS (JSON dataUrl) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        return { dataUrl: json.audioDataUrl };
      }
      if (json.audioBase64) {
        console.log(`[TTS] Local voice-clone SUCCESS (JSON base64) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        return { dataUrl: `data:${json.mimeType || "audio/mpeg"};base64,${json.audioBase64}` };
      }
      return { error: "Voice-clone server returned JSON with no audio payload." };
    }

    const arr = await res.arrayBuffer();
    if (!arr || arr.byteLength < 256) {
      const msg = `Voice-clone returned tiny/empty audio (${arr?.byteLength ?? 0} bytes, content-type=${ctype || "unknown"}).`;
      console.warn(`[TTS] ${msg}`);
      return { error: msg };
    }
    const mime = ctype.startsWith("audio/") ? ctype.split(";")[0] : "audio/wav";
    console.log(
      `[TTS] Local voice-clone SUCCESS (${arr.byteLength} bytes, ${mime}) in ${((Date.now() - t0) / 1000).toFixed(1)}s`
    );
    return { dataUrl: `data:${mime};base64,${Buffer.from(arr).toString("base64")}` };
  } catch (err) {
    const msg = `Voice-clone request failed: ${err instanceof Error ? err.message : String(err)}`;
    console.warn(`[TTS] ${msg}`);
    return { error: msg };
  }
}

async function synthesizeWithEdgeNeural(
  text: string,
  language: ContentLanguage | string,
  options?: VoiceSynthesisOptions
): Promise<Buffer | undefined> {
  const { voices, vibe } = resolveNeuralVoiceCandidates(language, options, text);
  const prosody = resolveProsodySettings(language, options?.narratorPitch, vibe);
  const ssmlBody = buildNaturalSsmlText(text);

  for (const voice of voices) {
    const tts = new MsEdgeTTS();
    try {
      await Promise.race([
        tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Edge TTS metadata timeout")), 7500)
        ),
      ]);

      let streamResult: { audioStream: NodeJS.ReadableStream };
      try {
        streamResult = tts.toStream(ssmlBody, prosody);
      } catch {
        streamResult = tts.toStream(text, prosody);
      }

      const chunks: Buffer[] = [];
      const buffer = await new Promise<Buffer>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Edge TTS stream timeout")),
          12000
        );
        streamResult.audioStream.on("data", (chunk: Buffer) => chunks.push(chunk));
        streamResult.audioStream.on("end", () => {
          clearTimeout(timer);
          resolve(Buffer.concat(chunks));
        });
        streamResult.audioStream.on("error", (err: Error) => {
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
 * Synthesizes warm, natural human-cadence voiceover audio:
 * 1) Optional self-hosted free voice-clone endpoint (`LOCAL_TTS_URL`)
 * 2) Expressive SSML Microsoft Edge Neural 96kbps HD voices (`hi-IN-MadhurNeural`, etc.)
 * 3) Google Translate TTS fallback
 */
export async function synthesizeVoiceoverClip(
  text: string,
  language: ContentLanguage | string,
  options?: VoiceSynthesisOptions
): Promise<string | undefined> {
  const cleaned = cleanSpokenText(text, language);
  if (!cleaned) return undefined;

  const localCloned = await synthesizeWithLocalCloneServer(
    cleaned,
    language,
    options
  );
  if (localCloned.dataUrl) {
    return localCloned.dataUrl;
  }

  const neuralBuffer = await synthesizeWithEdgeNeural(cleaned, language, options);
  if (neuralBuffer) {
    return `data:audio/mpeg;base64,${neuralBuffer.toString("base64")}`;
  }

  const fallbackBuffer = await synthesizeWithGoogleFallback(cleaned, language);
  if (fallbackBuffer) {
    return `data:audio/mpeg;base64,${fallbackBuffer.toString("base64")}`;
  }

  return undefined;
}

interface RawWordBoundaryItem {
  Type?: string;
  Data?: {
    Offset?: number;
    Duration?: number;
  };
}

function joinSceneLineForContinuousFlow(line: string, isLast: boolean): string {
  const clean = cleanSpokenText(line);
  if (!clean) return "";
  if (isLast) {
    return /[.!?।]$/.test(clean) ? clean : `${clean}.`;
  }
  // Do NOT inject forced commas between every scene line — let the thought flow naturally
  return clean;
}

async function consumeEdgeStreamToBuffer(
  streamResult: {
    audioStream: NodeJS.ReadableStream;
    metadataStream: NodeJS.ReadableStream | null;
  },
  wordBoundaries: Array<{ startSec: number; endSec: number }>
): Promise<Buffer> {
  if (streamResult.metadataStream) {
    streamResult.metadataStream.on("data", (chunk: Buffer) => {
      try {
        const parsed = JSON.parse(chunk.toString("utf8")) as {
          Metadata?: RawWordBoundaryItem[];
        };
        for (const item of parsed.Metadata || []) {
          if (
            item.Type === "WordBoundary" &&
            typeof item.Data?.Offset === "number"
          ) {
            const startSec = item.Data.Offset / 10_000_000;
            const durSec = (item.Data.Duration || 0) / 10_000_000;
            wordBoundaries.push({
              startSec,
              endSec: startSec + durSec,
            });
          }
        }
      } catch {
        // ignore malformed metadata packet
      }
    });
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const timer = setTimeout(
      () => reject(new Error("Edge TTS continuous stream timeout")),
      16000
    );
    streamResult.audioStream.on("data", (chunk: Buffer) => chunks.push(chunk));
    streamResult.audioStream.on("end", () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    streamResult.audioStream.on("error", (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function prepareScriptForContinuousClone(lines: string[]): string {
  // Replace mid-script hard stops ('.' / '।' / ';') with commas so XTTS-v2 keeps
  // rising confident momentum across scenes instead of doing stop-stop prosody resets.
  const active = lines.map((l) => l.trim()).filter(Boolean);
  if (active.length === 0) return "";
  const smoothLines = active.map((line, idx) => {
    const isLast = idx === active.length - 1;
    let s = line
      .replace(/\.{2,}/g, ", ")
      .replace(/[;|]+/g, ", ")
      .replace(/\s+/g, " ")
      .trim();
    if (!isLast) {
      s = s.replace(/[.।]+\s*/g, ", ").replace(/,+$/g, "").trim();
      if (!/[?!,]$/.test(s)) s = `${s},`;
    } else {
      s = s.replace(/[.।]+$/g, "").trim();
      if (!/[?!]$/.test(s)) s = `${s}.`;
    }
    return s;
  });
  return smoothLines.join(" ").replace(/,\s*,+/g, ",").replace(/\s+/g, " ").trim();
}

/**
 * Synthesizes ALL Reel scenes in ONE single continuous human-flow voiceover stream
 * (auto-selecting confident brand voice + dynamic multi-beat SSML prosody + Edge WordBoundary timings)
 * so there are zero choppy restarts, flat AI monotone, or sluggish gaps between scenes.
 */
export async function synthesizeContinuousStoryboardAudio(params: {
  sceneLines: string[];
  language: ContentLanguage | string;
  options?: VoiceSynthesisOptions;
  probeDurationSec: (mp3Buffer: Buffer) => Promise<number>;
}): Promise<ContinuousNarrationResult | undefined> {
  const cleanedLines = params.sceneLines.map((l) =>
    cleanSpokenText(l, params.language)
  );
  const nonEmptyCount = cleanedLines.filter(Boolean).length;
  if (nonEmptyCount === 0) return undefined;

  const fullScript = cleanedLines
    .map((line, i) => joinSceneLineForContinuousFlow(line, i === cleanedLines.length - 1))
    .filter(Boolean)
    .join(" ");
  if (!fullScript) return undefined;

  // If self-hosted voice clone URL is configured, use it continuously for the full script first
  let voiceFallbackReason: string | undefined;
  const hasSavedSample = Boolean(params.options?.voiceSampleDataUrl?.trim());
  const endpoint = process.env.LOCAL_TTS_URL?.trim();
  if (endpoint) {
    const cloneScript = prepareScriptForContinuousClone(cleanedLines) || fullScript;
    const clonedRes = await synthesizeWithLocalCloneServer(
      cloneScript,
      params.language,
      params.options
    );
    if (clonedRes.dataUrl && clonedRes.dataUrl.includes(",")) {
      const audioBuffer = Buffer.from(clonedRes.dataUrl.split(",")[1], "base64");
      const totalSec = await params.probeDurationSec(audioBuffer);
      if (totalSec > 0.3) {
        const timings = computeProportionalSceneTimings(cleanedLines, totalSec);
        return {
          audioBuffer,
          voiceUsed: "local-voice-clone",
          leadTrimSec: 0,
          totalAudioSec: totalSec,
          sceneTimings: timings,
        };
      }
      voiceFallbackReason = `Voice-clone returned ${audioBuffer.byteLength} bytes, but FFmpeg probed duration ${totalSec}s.`;
    } else if (hasSavedSample) {
      voiceFallbackReason =
        clonedRes.error ||
        "LOCAL_TTS_URL voice-clone server did not respond or returned empty audio, so PostLok fell back to Studio AI voice.";
    }
  } else if (hasSavedSample) {
    voiceFallbackReason =
      "Your Brand Voice audio sample is saved, but automatic voice cloning requires LOCAL_TTS_URL (running backend/voice-clone-server). To use your exact real voice immediately without a clone server, click Upload Audio or Record My Voice inside Video Studio.";
  }

  const { voices, vibe } = resolveNeuralVoiceCandidates(
    params.language,
    params.options,
    fullScript
  );
  const prosody = resolveProsodySettings(
    params.language,
    params.options?.narratorPitch,
    vibe
  );
  const naturalBody = buildNaturalSsmlText(fullScript);

  for (const voice of voices) {
    const tts = new MsEdgeTTS();
    try {
      await Promise.race([
        tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
          wordBoundaryEnabled: true,
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Edge TTS metadata timeout")), 8000)
        ),
      ]);

      let streamResult: {
        audioStream: NodeJS.ReadableStream;
        metadataStream: NodeJS.ReadableStream | null;
      };
      const wordBoundaries: Array<{ startSec: number; endSec: number }> = [];
      let audioBuffer: Buffer = Buffer.alloc(0);

      // Single continuous <prosody> envelope with zero synthetic <break> overrides for seamless human speech flow
      try {
        const singleFlowSsml = buildSingleFlowSsml({
          voice,
          fullScript,
          language: params.language,
          pitchPreset: params.options?.narratorPitch,
          vibe,
        });
        streamResult = tts.rawToStream(singleFlowSsml);
        audioBuffer = await consumeEdgeStreamToBuffer(streamResult, wordBoundaries);
      } catch {
        wordBoundaries.length = 0;
        try {
          streamResult = tts.toStream(naturalBody, prosody);
        } catch {
          streamResult = tts.toStream(fullScript, prosody);
        }
        audioBuffer = await consumeEdgeStreamToBuffer(streamResult, wordBoundaries);
      }

      if (audioBuffer.byteLength <= 512) {
        wordBoundaries.length = 0;
        streamResult = tts.toStream(naturalBody, prosody);
        audioBuffer = await consumeEdgeStreamToBuffer(streamResult, wordBoundaries);
      }

      if (audioBuffer.byteLength <= 512) continue;

      const rawDur = await params.probeDurationSec(audioBuffer);
      const lastBoundaryEnd =
        wordBoundaries.length > 0
          ? wordBoundaries[wordBoundaries.length - 1].endSec
          : 0;
      const totalRawSec = Math.max(rawDur, lastBoundaryEnd);
      if (totalRawSec <= 0.3) continue;

      const firstSpokenSec =
        wordBoundaries.length > 0 ? wordBoundaries[0].startSec : 0;
      const leadTrimSec =
        firstSpokenSec > 0.08 ? Number((firstSpokenSec - 0.04).toFixed(3)) : 0;
      const effectiveTotalSec = Math.max(
        0.5,
        Number((totalRawSec - leadTrimSec).toFixed(3))
      );

      const sceneWordCounts = cleanedLines.map(
        (l) => l.split(/\s+/).filter(Boolean).length
      );
      const totalDeclaredWords = sceneWordCounts.reduce((s, n) => s + n, 0);

      let sceneTimings: ContinuousNarrationSceneTiming[];
      if (
        wordBoundaries.length >= Math.max(3, Math.floor(totalDeclaredWords * 0.7))
      ) {
        let bCursor = 0;
        sceneTimings = cleanedLines.map((line, i) => {
          const shareWords = Math.round(
            (sceneWordCounts[i] / Math.max(1, totalDeclaredWords)) *
            wordBoundaries.length
          );
          const startIdx = Math.min(wordBoundaries.length - 1, bCursor);
          const isLast = i === cleanedLines.length - 1;
          const endIdx = isLast
            ? wordBoundaries.length - 1
            : Math.min(
              wordBoundaries.length - 1,
              Math.max(startIdx, bCursor + Math.max(1, shareWords) - 1)
            );
          bCursor = endIdx + 1;

          const rawStart = i === 0 ? 0 : Math.max(0, wordBoundaries[startIdx].startSec - leadTrimSec);
          const rawEnd = isLast
            ? effectiveTotalSec
            : Math.max(
              rawStart + 0.4,
              (wordBoundaries[Math.min(wordBoundaries.length - 1, endIdx + 1)]?.startSec ??
                wordBoundaries[endIdx].endSec) - leadTrimSec
            );

          return {
            sceneIndex: i,
            startSec: Number(rawStart.toFixed(3)),
            endSec: Number(rawEnd.toFixed(3)),
          };
        });
      } else {
        sceneTimings = computeProportionalSceneTimings(
          cleanedLines,
          effectiveTotalSec
        );
      }

      // Guarantee strict monotonic durations
      for (let i = 0; i < sceneTimings.length; i += 1) {
        if (i > 0 && sceneTimings[i].startSec !== sceneTimings[i - 1].endSec) {
          sceneTimings[i].startSec = sceneTimings[i - 1].endSec;
        }
        if (sceneTimings[i].endSec <= sceneTimings[i].startSec + 0.45) {
          sceneTimings[i].endSec = Number(
            (sceneTimings[i].startSec + 0.6).toFixed(3)
          );
        }
      }

      return {
        audioBuffer,
        voiceUsed: voice,
        ...(voiceFallbackReason ? { voiceFallbackReason } : {}),
        leadTrimSec,
        totalAudioSec: sceneTimings[sceneTimings.length - 1]?.endSec || effectiveTotalSec,
        sceneTimings,
      };
    } catch {
      // try next voice candidate
    } finally {
      try {
        tts.close();
      } catch {
        // ignore close error
      }
    }
  }

  return undefined;
}

function computeProportionalSceneTimings(
  lines: string[],
  totalSec: number
): ContinuousNarrationSceneTiming[] {
  const weights = lines.map((l) => Math.max(8, l.length));
  const sum = weights.reduce((a, b) => a + b, 0);
  let cursor = 0;
  return lines.map((_, i) => {
    const startSec = Number(cursor.toFixed(3));
    const endSec =
      i === lines.length - 1
        ? Number(totalSec.toFixed(3))
        : Number((cursor + totalSec * (weights[i] / sum)).toFixed(3));
    cursor = endSec;
    return { sceneIndex: i, startSec, endSec };
  });
}

/**
 * Generates synced human-tone MP3 voiceover clips for every scene in a 5-scene Reel storyboard.
 */
export async function synthesizeStoryboardVoiceovers(
  scenes: VideoSceneDTO[],
  language: ContentLanguage | string,
  options?: VoiceSynthesisOptions
): Promise<{ scenes: VideoSceneDTO[]; audioGeneratedCount: number }> {
  const result: VideoSceneDTO[] = new Array(scenes.length);
  let audioGeneratedCount = 0;

  for (let i = 0; i < scenes.length; i += 2) {
    const batch = scenes.slice(i, i + 2);
    await Promise.all(
      batch.map(async (scene, offset) => {
        const idx = i + offset;
        const spoken = scene.voiceoverLine?.trim() || scene.caption?.trim() || "";
        const audioDataUrl = await synthesizeVoiceoverClip(
          spoken,
          language,
          options
        );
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
