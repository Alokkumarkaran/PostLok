import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Resvg } from "@resvg/resvg-js";
import ffmpegStatic from "ffmpeg-static";
import {
  getBackendAssetsDir,
  resolveBackendRoot,
  resolvePublicFilePath,
} from "../config/paths";
import {
  MAX_VIDEO_SCENE_COUNT,
  type CaptionStyle,
  type ContentLanguage,
  type NarratorPitchPreset,
  type VideoMotionStyle,
} from "../shared/constants";
import type { VideoSceneDTO } from "../shared/types";
import { saveGeneratedVideo } from "./storageService";
import {
  synthesizeContinuousStoryboardAudio,
  synthesizeVoiceoverClip,
} from "./ttsService";

const execFileAsync = promisify(execFile);

export interface RenderReelMp4Params {
  postId?: string;
  scenes: VideoSceneDTO[];
  fallbackImageUrl?: string;
  language: ContentLanguage | string;
  hookOverlay?: string;
  motionStyle?: VideoMotionStyle;
  captionStyle?: CaptionStyle;
  accentColor?: string;
  narratorVoice?: string;
  narratorPitch?: NarratorPitchPreset;
  voiceSampleDataUrl?: string;
  audioMood?: string;
  customVoiceoverDataUrl?: string;
  onProgress?: (pct: number, message: string) => void;
}

export interface RenderReelMp4Result {
  videoUrl: string;
  localPath: string;
  durationSec: number;
  sceneCount: number;
  voiceoverCount: number;
  sizeBytes: number;
}

interface PreparedScene {
  index: number;
  imagePath: string;
  caption: string;
  highlightWord: string;
  voiceoverLine: string;
  voicePath?: string;
  voiceDurationSec: number;
  basePlaySec: number;
  clipDurSec: number;
  startSec: number;
  endSec: number;
}

interface PhraseWordTiming {
  word: string;
  startOffsetMs: number;
  revealOffsetMs: number;
  isFocus: boolean;
  isStopword: boolean;
}

interface KineticPhraseEvent {
  sceneIndex: number;
  lines: string[];
  winStart: number;
  winEnd: number;
  wordTimings: PhraseWordTiming[];
  isDevanagari: boolean;
  isHook: boolean;
}

const CAPTION_HINDI_STOPWORDS = new Set([
  "है",
  "हैं",
  "था",
  "थे",
  "थी",
  "का",
  "की",
  "के",
  "को",
  "में",
  "से",
  "पर",
  "और",
  "या",
  "यह",
  "वह",
  "जो",
  "कि",
  "तो",
  "भी",
  "ही",
  "एक",
  "इस",
  "उस",
  "कर",
  "रहा",
  "रही",
  "हो",
  "गया",
  "गई",
]);

const CAPTION_ENGLISH_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "was",
  "were",
  "to",
  "of",
  "in",
  "on",
  "at",
  "for",
  "and",
  "or",
  "but",
  "this",
  "that",
  "with",
  "you",
  "your",
  "it",
]);

function hasDevanagariScript(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function cleanCaptionDisplayText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, "")
    .replace(/#[a-zA-Z0-9_\u0900-\u097F]+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveSceneCaptionAndVoice(
  scene: VideoSceneDTO,
  language: ContentLanguage | string,
  fallbackHook: string
): { voiceText: string; captionText: string } {
  const voice = cleanCaptionDisplayText(scene.voiceoverLine || "");
  const cap = cleanCaptionDisplayText(scene.caption || "");
  const cleanHook = cleanCaptionDisplayText(fallbackHook);

  if (language === "Hindi") {
    if (voice && hasDevanagariScript(voice)) {
      return { voiceText: voice, captionText: voice };
    }
    if (cap && hasDevanagariScript(cap)) {
      return { voiceText: cap, captionText: cap };
    }
    if (cleanHook && hasDevanagariScript(cleanHook)) {
      return { voiceText: voice || cleanHook, captionText: cleanHook };
    }
  }

  const chosen = voice || cap || cleanHook;
  return { voiceText: chosen, captionText: chosen };
}

function pickBeatFocusWord(
  beatText: string,
  highlightHint: string,
  preferHindi: boolean
): string {
  const words = beatText
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.,!?।"'`~:;()]/g, ""))
    .filter(Boolean);
  if (words.length === 0) return "";

  const cleanHint = highlightHint
    .trim()
    .toLowerCase()
    .replace(/[.,!?।"'`~:;()]/g, "");
  if (cleanHint) {
    const matched = words.find(
      (w) =>
        w.toLowerCase() === cleanHint ||
        cleanHint.split(/\s+/).includes(w.toLowerCase())
    );
    if (matched) return matched;
  }

  const meaningful = words.filter((w) => {
    const low = w.toLowerCase();
    if (preferHindi || hasDevanagariScript(w)) {
      return !CAPTION_HINDI_STOPWORDS.has(w) && w.length >= 2;
    }
    return !CAPTION_ENGLISH_STOPWORDS.has(low) && low.length >= 3;
  });

  const pool = meaningful.length > 0 ? meaningful : words;
  return pool.reduce((best, cur) => (cur.length > best.length ? cur : best), pool[0]);
}

/**
 * Builds non-overlapping rhythmic 2-4 word phrases per scene with character-weighted word reveal timings.
 */
function buildScenePhraseEvents(params: {
  sceneIndex: number;
  text: string;
  startSec: number;
  endSec: number;
  voiceDurationSec: number;
  highlightHint: string;
  isHindi: boolean;
  isFinalScene: boolean;
  totalDurationSec: number;
}): KineticPhraseEvent[] {
  const words = cleanCaptionDisplayText(params.text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const isDevanagari = hasDevanagariScript(params.text);
  const maxCharsPerPhrase = isDevanagari || params.isHindi ? 24 : 23;
  const maxWordsPerPhrase = 3;
  const phrases: string[][] = [];
  let current: string[] = [];

  for (const w of words) {
    const nextStr = [...current, w].join(" ");
    if (
      current.length > 0 &&
      (current.length >= maxWordsPerPhrase || nextStr.length > maxCharsPerPhrase)
    ) {
      phrases.push(current);
      current = [w];
    } else {
      current.push(w);
    }
  }
  if (current.length > 0) {
    if (
      current.length === 1 &&
      phrases.length > 0 &&
      phrases[phrases.length - 1].length <= 3
    ) {
      phrases[phrases.length - 1].push(current[0]);
    } else {
      phrases.push(current);
    }
  }

  const sceneWindowStart = params.sceneIndex === 0 ? 0.04 : params.startSec + 0.04;
  const sceneWindowEnd = params.isFinalScene
    ? params.totalDurationSec + 0.45
    : Math.max(sceneWindowStart + 0.5, params.endSec - 0.02);
  const totalSceneSpan = Math.max(0.5, sceneWindowEnd - sceneWindowStart);

  const voiceSpan =
    params.voiceDurationSec > 0
      ? Math.min(totalSceneSpan, Math.max(0.45, params.voiceDurationSec))
      : totalSceneSpan;
  const speechEnd = Math.min(sceneWindowEnd, sceneWindowStart + voiceSpan);

  const phraseWeights = phrases.map((p) => Math.max(4, p.join(" ").length));
  const totalPhraseWeight = phraseWeights.reduce((sum, w) => sum + w, 0);

  const events: KineticPhraseEvent[] = [];
  let phraseCursor = sceneWindowStart;

  phrases.forEach((pWords, pIdx) => {
    const isLastPhrase = pIdx === phrases.length - 1;
    const pShare = totalSceneSpan * (phraseWeights[pIdx] / totalPhraseWeight);
    const phraseStart = Number(phraseCursor.toFixed(3));
    const phraseEnd = isLastPhrase
      ? Number(sceneWindowEnd.toFixed(3))
      : Number((phraseStart + pShare).toFixed(3));
    phraseCursor = phraseEnd;

    const phraseText = pWords.join(" ");
    const phraseFocus = pickBeatFocusWord(
      phraseText,
      params.highlightHint,
      params.isHindi
    );
    const cleanFocus = phraseFocus
      .trim()
      .toLowerCase()
      .replace(/[.,!?।"'`~:;()]/g, "");

    const lines = balanceCaptionLines(
      phraseText,
      isDevanagari || params.isHindi ? 15 : 16
    );

    const phraseSpan = Math.max(0.24, phraseEnd - phraseStart);
    const activeSpeechSpan = isLastPhrase
      ? Math.max(0.24, Math.min(phraseSpan, speechEnd - phraseStart))
      : phraseSpan * 0.85;
    const wordWeights = pWords.map((w) => Math.max(2, w.length));
    const totalWordWeight = wordWeights.reduce((sum, w) => sum + w, 0);

    let elapsedSec = 0;
    const wordTimings: PhraseWordTiming[] = pWords.map((word, wIdx) => {
      const wShareSec =
        activeSpeechSpan * (wordWeights[wIdx] / totalWordWeight);
      const startOffsetMs = wIdx === 0 ? 0 : Math.round(elapsedSec * 1000);
      const revealOffsetMs = wIdx === 0 ? 22 : startOffsetMs + 22;
      elapsedSec += wShareSec;

      const stripped = word
        .trim()
        .toLowerCase()
        .replace(/[.,!?।"'`~:;()]/g, "");
      const isFocus =
        Boolean(cleanFocus) &&
        stripped.length > 0 &&
        (cleanFocus === stripped ||
          cleanFocus.split(/\s+/).includes(stripped) ||
          (cleanFocus.length >= 3 && stripped.includes(cleanFocus)));
      const isStopword =
        hasDevanagariScript(word)
          ? CAPTION_HINDI_STOPWORDS.has(stripped)
          : CAPTION_ENGLISH_STOPWORDS.has(stripped.toLowerCase());

      return {
        word,
        startOffsetMs,
        revealOffsetMs,
        isFocus,
        isStopword,
      };
    });

    events.push({
      sceneIndex: params.sceneIndex,
      lines,
      winStart: phraseStart,
      winEnd: Math.max(phraseStart + 0.25, phraseEnd),
      wordTimings,
      isDevanagari,
      isHook: params.sceneIndex === 0 && pIdx === 0,
    });
  });

  return events;
}

function resolveFfmpegBinary(): string {
  const custom = process.env.FFMPEG_PATH?.trim();
  if (custom && fsSync.existsSync(custom)) {
    return custom;
  }
  if (ffmpegStatic && fsSync.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  const candidate = path.join(
    resolveBackendRoot(),
    "node_modules",
    "ffmpeg-static",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
  );
  if (fsSync.existsSync(candidate)) {
    return candidate;
  }
  return "ffmpeg";
}

function hexToAssBgr(hex: string, fallback = "#fbbf24"): string {
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback;
  const r = clean.slice(1, 3).toUpperCase();
  const g = clean.slice(3, 5).toUpperCase();
  const b = clean.slice(5, 7).toUpperCase();
  return `&H${b}${g}${r}&`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, "")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")");
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
}

function formatAssTimestamp(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.round((clamped - Math.floor(clamped)) * 100));
  return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function resolveAssFontNames(): {
  hindiFont: string;
  hindiHookFont: string;
  latinFont: string;
  fontsDir: string | null;
} {
  const assetsFontsDir = path.join(getBackendAssetsDir(), "fonts");
  const hasNoto = fsSync.existsSync(path.join(assetsFontsDir, "NotoSansDevanagari-Bold.ttf"));
  const hasMukta = fsSync.existsSync(path.join(assetsFontsDir, "Mukta-Bold.ttf"));
  const hasHind = fsSync.existsSync(path.join(assetsFontsDir, "Hind-Bold.ttf"));
  const hasPoppins = fsSync.existsSync(path.join(assetsFontsDir, "Poppins-ExtraBold.ttf"));

  const hindiFont = hasNoto
    ? "Noto Sans Devanagari"
    : hasHind
      ? "Hind"
      : "Nirmala UI";
  const hindiHookFont = hasMukta ? "Mukta" : hindiFont;
  const latinFont = hasPoppins ? "Poppins" : "Segoe UI";
  return {
    hindiFont,
    hindiHookFont,
    latinFont,
    fontsDir: fsSync.existsSync(assetsFontsDir) ? assetsFontsDir : null,
  };
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function balanceCaptionLines(text: string, maxCharsPerLine = 16): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words;
  const full = words.join(" ");
  if (full.length <= maxCharsPerLine && words.length <= 3) {
    return [full];
  }

  // Split near the character midpoint so 2-line captions & hooks look balanced without orphan words
  let bestIdx = Math.ceil(words.length / 2);
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const left = words.slice(0, i).join(" ");
    const right = words.slice(i).join(" ");
    const diff = Math.abs(left.length - right.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  const line1 = words.slice(0, bestIdx).join(" ");
  const line2 = words.slice(bestIdx).join(" ");
  return [line1, line2].filter(Boolean);
}

function getMeasurementFontFiles(fontsDir: string | null): string[] {
  if (!fontsDir) return [];
  return [
    "NotoSansDevanagari-Bold.ttf",
    "Hind-Bold.ttf",
    "Mukta-Bold.ttf",
    "Poppins-ExtraBold.ttf",
  ]
    .map((name) => path.join(fontsDir, name))
    .filter((p) => fsSync.existsSync(p));
}

function measureSvgTextWidthPx(
  line: string,
  fontFamily: string,
  fontSize: number,
  fontFiles: string[]
): number {
  const escaped = line
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="360"><text x="0" y="180" font-family="${fontFamily}" font-weight="700" font-size="${fontSize}">${escaped}</text></svg>`;
  const resvg = new Resvg(
    svg,
    fontFiles.length > 0
      ? { font: { fontFiles, loadSystemFonts: false } }
      : undefined
  );
  const bbox = resvg.getBBox();
  return bbox ? bbox.width : line.length * fontSize * 0.58;
}

function fitAssFontSizeForLines(params: {
  lines: string[];
  fontFamily: string;
  fontFiles: string[];
  targetWidthPx: number;
  minFs: number;
  maxFs: number;
  popScale?: number;
}): number {
  const {
    lines,
    fontFamily,
    fontFiles,
    targetWidthPx,
    minFs,
    maxFs,
    popScale = 1.08,
  } = params;
  // ASS Fontsize on PlayResY=1280 renders ~0.78x of raw SVG em-width
  const ASS_TO_SVG_RATIO = 0.78;
  for (let fsPx = maxFs; fsPx >= minFs; fsPx -= 2) {
    const widest = Math.max(
      ...lines.map((l) => measureSvgTextWidthPx(l, fontFamily, fsPx, fontFiles))
    );
    if (widest * ASS_TO_SVG_RATIO * popScale + 28 <= targetWidthPx) {
      return fsPx;
    }
  }
  return minFs;
}

function pickPremiumWordColorAss(params: {
  wordIdx: number;
  phraseIdx: number;
  timing: PhraseWordTiming;
  captionStyle: CaptionStyle;
  accentAss: string;
}): string {
  const { wordIdx, phraseIdx, timing, captionStyle, accentAss } = params;
  const white = "&HFFFFFF&";
  if (captionStyle === "clean") {
    return timing.isFocus ? accentAss : white;
  }

  const multiPalette = [
    accentAss,
    "&HF8BD38&", // Sky Cyan (#38bdf8)
    "&H8571FB&", // Coral Pink (#fb7185)
    "&H99D334&", // Emerald Mint (#34d399)
    "&H24BFFB&", // Warm Gold (#fbbf24)
    "&HFC84C0&", // Electric Lavender (#c084fc)
  ].filter((c, idx, arr) => arr.indexOf(c) === idx);

  if (timing.isFocus) {
    return multiPalette[(phraseIdx + wordIdx) % multiPalette.length];
  }

  if (!timing.isStopword && (wordIdx + phraseIdx) % 2 === 0) {
    return multiPalette[(phraseIdx + wordIdx + 1) % multiPalette.length];
  }
  return white;
}

function buildBottomScrimPng(outputPath: string): void {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280">
  <defs>
    <linearGradient id="proTopScrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#03050a" stop-opacity="0.86" />
      <stop offset="46%" stop-color="#03050a" stop-opacity="0.52" />
      <stop offset="100%" stop-color="#03050a" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="proBottomScrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#03050a" stop-opacity="0" />
      <stop offset="46%" stop-color="#03050a" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#03050a" stop-opacity="0.80" />
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="720" height="500" fill="url(#proTopScrim)" />
  <rect x="0" y="590" width="720" height="690" fill="url(#proBottomScrim)" />
</svg>`;
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: 720 } });
  fsSync.writeFileSync(outputPath, resvg.render().asPng());
}

/**
 * Formats the opening top-of-video curiosity hook (0.0s..4.0s) in massive, near-full-width
 * 2-tone editorial lettering engineered to lock viewers in until the final payoff.
 */
function buildTopHookAssDialogue(params: {
  hookText: string;
  accentAss: string;
  endSec: number;
  hindiHookFont: string;
  latinFont: string;
  fontFiles: string[];
}): string | null {
  const cleanHook = cleanCaptionDisplayText(params.hookText);
  if (!cleanHook) return null;

  const isDevanagari = hasDevanagariScript(cleanHook);
  const styleName = isDevanagari ? "ReelTopHookHi" : "ReelTopHookEn";
  const fontFamily = isDevanagari ? params.hindiHookFont : params.latinFont;
  const lines = balanceCaptionLines(cleanHook, isDevanagari ? 15 : 16);
  if (lines.length === 0) return null;

  const dynamicHookFs = fitAssFontSizeForLines({
    lines,
    fontFamily,
    fontFiles: params.fontFiles,
    targetWidthPx: 688,
    minFs: 74,
    maxFs: 140,
    popScale: 1.07,
  });

  // Color hierarchy: emphasize key words / punchline in vibrant brand accent, setup in blinding Snow White
  const formattedLines = lines.map((line, lIdx) => {
    const tokens = line.trim().split(/\s+/).filter(Boolean);
    return tokens
      .map((tok, tIdx) => {
        const stripped = tok
          .trim()
          .toLowerCase()
          .replace(/[.,!?।"'`~:;()]/g, "");
        const isStop = isDevanagari
          ? CAPTION_HINDI_STOPWORDS.has(stripped)
          : CAPTION_ENGLISH_STOPWORDS.has(stripped);
        const isHighlighted =
          lines.length > 1
            ? lIdx === lines.length - 1 && (!isStop || tIdx === tokens.length - 1)
            : !isStop && (tIdx === tokens.length - 1 || tIdx === 0 || /\d/.test(tok));
        const colorTag = isHighlighted ? `\\1c${params.accentAss}` : "\\1c&HFFFFFF&";
        return `{${colorTag}}${escapeAssText(tok)}`;
      })
      .join(" ");
  });

  const endTs = formatAssTimestamp(Math.max(2.0, params.endSec));
  return `Dialogue: 1,0:00:00.00,${endTs},${styleName},,0,0,0,,{\\an8\\fs${dynamicHookFs}\\move(360,36,360,58,0,220)\\fad(60,260)\\fscx108\\fscy108\\t(0,180,\\fscx100\\fscy100)}${formattedLines.join("\\N")}`;
}

/**
 * Generates an ASS subtitle file using HarfBuzz-backed libass for:
 * - Zero Devanagari matra overlap or dotted circles (Spacing=0 keeps GSUB/GPOS intact)
 * - Exact Resvg pixel-width fitted giant typography (72–140px, zero edge clipping)
 * - Opening top-of-video near-full-width two-tone Hook Headline + bottom kinetic multi-color captions
 */
function buildKineticAssCaptionsFile(params: {
  events: KineticPhraseEvent[];
  topHookText?: string;
  topHookEndSec?: number;
  accentColor: string;
  captionStyle: CaptionStyle;
  outputPath: string;
}): { fontsDir: string | null; hasTopHook: boolean } {
  const { events, accentColor, captionStyle, outputPath } = params;
  const { hindiFont, hindiHookFont, latinFont, fontsDir } = resolveAssFontNames();
  const fontFiles = getMeasurementFontFiles(fontsDir);
  const safeAccent = /^#[0-9a-f]{6}$/i.test(accentColor)
    ? accentColor
    : "#fbbf24";
  const accentAss = hexToAssBgr(
    safeAccent.toLowerCase() === "#6366f1" ? "#fbbf24" : safeAccent
  );

  const normalized = events.map((ev) => ({ ...ev }));
  for (let i = 0; i < normalized.length; i += 1) {
    if (i > 0 && normalized[i].winStart < normalized[i - 1].winEnd) {
      normalized[i].winStart = normalized[i - 1].winEnd;
    }
    if (normalized[i].winEnd <= normalized[i].winStart) {
      normalized[i].winEnd = Number((normalized[i].winStart + 0.25).toFixed(3));
    }
  }

  const dialogues = normalized.map((ev, pIdx) => {
    const styleName = ev.isDevanagari ? "ReelCapHi" : "ReelCapEn";
    const fontFamily = ev.isDevanagari ? hindiFont : latinFont;
    const popScale = ev.isHook ? 1.14 : 1.1;
    const fittedFs = fitAssFontSizeForLines({
      lines: ev.lines,
      fontFamily,
      fontFiles,
      targetWidthPx: 676,
      minFs: 72,
      maxFs: ev.isHook ? 138 : 134,
      popScale,
    });
    const fontScaleTag = ev.isHook
      ? `\\fs${fittedFs}\\fscx114\\fscy114\\t(0,130,\\fscx103\\fscy103)`
      : `\\fs${fittedFs}\\fscx110\\fscy110\\t(0,115,\\fscx100\\fscy100)`;

    let wordCursor = 0;
    const formattedLines = ev.lines.map((line) => {
      const lineTokens = line.trim().split(/\s+/).filter(Boolean);
      const renderedTokens = lineTokens.map((tok) => {
        const timing = ev.wordTimings[wordCursor] || {
          word: tok,
          startOffsetMs: 0,
          revealOffsetMs: 40,
          isFocus: false,
          isStopword: false,
        };
        const curIdx = wordCursor;
        wordCursor += 1;

        const targetColor = pickPremiumWordColorAss({
          wordIdx: curIdx,
          phraseIdx: pIdx,
          timing,
          captionStyle,
          accentAss,
        });
        const cleanTok = escapeAssText(tok);

        if (captionStyle === "typing" && curIdx > 0) {
          return `{\\alpha&HFF&\\1c${targetColor}\\t(${timing.startOffsetMs},${timing.revealOffsetMs},\\alpha&H00&)}${cleanTok}`;
        }
        return `{\\alpha&H00&\\1c${targetColor}}${cleanTok}`;
      });
      return renderedTokens.join(" ");
    });

    const startTs = formatAssTimestamp(ev.winStart);
    const endTs = formatAssTimestamp(ev.winEnd);
    return `Dialogue: 0,${startTs},${endTs},${styleName},,0,0,0,,{\\an2\\fad(50,35)${fontScaleTag}}${formattedLines.join("\\N")}`;
  });

  const topHookDialogue = params.topHookText
    ? buildTopHookAssDialogue({
      hookText: params.topHookText,
      accentAss,
      endSec: params.topHookEndSec ?? 4.0,
      hindiHookFont,
      latinFont,
      fontFiles,
    })
    : null;
  if (topHookDialogue) {
    dialogues.unshift(topHookDialogue);
  }

  // IMPORTANT: Keep Spacing=0 on ALL styles — non-zero Spacing disables HarfBuzz Devanagari ligature shaping and causes dotted circles
  const assDocument = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 720",
    "PlayResY: 1280",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ReelCapHi,${hindiFont},112,&H00FFFFFF,&H0024BFFB,&H0005070E,&HC4000000,-1,0,0,0,100,100,0,0,1,6.8,5.4,2,20,20,205,1`,
    `Style: ReelCapEn,${latinFont},114,&H00FFFFFF,&H0024BFFB,&H0005070E,&HC4000000,-1,0,0,0,100,100,0,0,1,6.8,5.4,2,20,20,205,1`,
    `Style: ReelTopHookHi,${hindiHookFont},110,&H00FFFFFF,${accentAss},&H0003050B,&HD8000000,-1,0,0,0,100,100,0,0,1,7.4,5.8,8,16,16,58,1`,
    `Style: ReelTopHookEn,${latinFont},112,&H00FFFFFF,${accentAss},&H0003050B,&HD8000000,-1,0,0,0,100,100,0,0,1,7.4,5.8,8,16,16,58,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...dialogues,
    "",
  ].join("\n");

  fsSync.writeFileSync(outputPath, `\uFEFF${assDocument}`, "utf8");
  return { fontsDir, hasTopHook: Boolean(topHookDialogue) };
}





async function resolveImageToLocalFile(
  imageUrl: string,
  destPath: string
): Promise<boolean> {
  if (!imageUrl) return false;
  try {
    if (imageUrl.startsWith("/")) {
      const absSource = resolvePublicFilePath(imageUrl);
      if (fsSync.existsSync(absSource)) {
        await fs.copyFile(absSource, destPath);
        return true;
      }
      return false;
    }

    if (imageUrl.startsWith("data:")) {
      const comma = imageUrl.indexOf(",");
      if (comma === -1) return false;
      const b64 = imageUrl.slice(comma + 1);
      await fs.writeFile(destPath, Buffer.from(b64, "base64"));
      return true;
    }

    const res = await fetch(imageUrl, { signal: AbortSignal.timeout(25000) });
    if (!res.ok) return false;
    const arr = await res.arrayBuffer();
    if (!arr || arr.byteLength === 0) return false;
    await fs.writeFile(destPath, Buffer.from(arr));
    return true;
  } catch {
    return false;
  }
}

async function probeAudioDurationSec(
  ffmpegPath: string,
  audioPath: string
): Promise<number> {
  try {
    await execFileAsync(ffmpegPath, ["-i", audioPath], { timeout: 10000 });
    return 0;
  } catch (err) {
    const stderr = String(
      (err as { stderr?: string | Buffer })?.stderr || ""
    );
    const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (!match) return 0;
    const hrs = Number(match[1]);
    const mins = Number(match[2]);
    const secs = Number(match[3]);
    return hrs * 3600 + mins * 60 + secs;
  }
}

function getZoompanExpression(motionPattern: number, frames: number): string {
  const f = Math.max(2, frames - 1);
  const ease = `(1-pow(1-on/${f},2.4))`;
  switch (motionPattern % 10) {
    case 0:
      return `z='1.02+0.085*${ease}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    case 1:
      return `z='1.105-0.085*${ease}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    case 2:
      return `z='1.08':x='(iw-iw/zoom)*${ease}':y='(ih-ih/zoom)/2'`;
    case 3:
      return `z='1.08':x='(iw-iw/zoom)*(1-${ease})':y='(ih-ih/zoom)/2'`;
    case 4:
      return `z='1.05+0.045*${ease}':x='(iw-iw/zoom)*${ease}':y='(ih-ih/zoom)*(0.2+0.6*${ease})'`;
    case 5:
      return `z='1.095-0.045*${ease}':x='(iw-iw/zoom)*(1-${ease})':y='(ih-ih/zoom)*(0.8-0.6*${ease})'`;
    case 6:
      return `z='1.07':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(0.75-0.45*${ease})'`;
    case 7:
      return `z='1.07':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(0.25+0.45*${ease})'`;
    case 8:
      return `z='1.03+0.065*${ease}':x='(iw-iw/zoom)*(0.35+0.3*${ease})':y='ih/2-(ih/zoom/2)'`;
    case 9:
    default:
      return `z='1.09-0.055*${ease}':x='(iw-iw/zoom)*(0.65-0.3*${ease})':y='ih/2-(ih/zoom/2)'`;
  }
}

function resolveOptionalMoodMusicFile(audioMood?: string): string | null {
  const audioDir = path.join(getBackendAssetsDir(), "audio");
  if (!fsSync.existsSync(audioDir)) return null;
  const moodLow = (audioMood || "").toLowerCase();
  const candidates = moodLow.includes("inspir")
    ? ["inspiring.mp3", "cinematic.mp3", "default.mp3"]
    : moodLow.includes("upbeat")
      ? ["upbeat.mp3", "creator.mp3", "default.mp3"]
      : moodLow.includes("calm")
        ? ["calm.mp3", "focus.mp3", "default.mp3"]
        : ["warm.mp3", "storytelling.mp3", "default.mp3"];

  for (const name of candidates) {
    const p = path.join(audioDir, name);
    if (fsSync.existsSync(p)) return p;
  }
  return null;
}

function runFfmpegWithProgress(
  ffmpegPath: string,
  args: string[],
  totalDurationSec: number,
  onProgress?: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { windowsHide: true });
    let stderrLog = "";

    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      stderrLog += text.slice(-4000);
      if (stderrLog.length > 8000) stderrLog = stderrLog.slice(-4000);

      if (onProgress && totalDurationSec > 0) {
        const matches = [...text.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
        const last = matches[matches.length - 1];
        if (last) {
          const secs =
            Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
          const pct = Math.min(99, Math.round((secs / totalDurationSec) * 100));
          onProgress(pct);
        }
      }
    });

    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) {
        onProgress?.(100);
        resolve();
      } else {
        reject(
          new Error(
            `FFmpeg exited with code ${code}: ${stderrLog.slice(-420).trim()}`
          )
        );
      }
    });
  });
}

function parseDataUrlToBuffer(dataUrl: string): { buffer: Buffer; ext: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const ext = mime.includes("webm")
    ? "webm"
    : mime.includes("wav")
      ? "wav"
      : mime.includes("ogg")
        ? "ogg"
        : mime.includes("mp4") || mime.includes("m4a")
          ? "m4a"
          : "mp3";
  return { buffer: Buffer.from(match[2], "base64"), ext };
}

/**
 * Generates an animated 9:16 MP4 Reel video on the server using FFmpeg:
 * - Combines all 4-5 distinct Cloudflare scene images
 * - Applies smooth 30 FPS Ken Burns motion + xfade transitions + top progress bar
 * - Overlays overlap-free Hind/Poppins Resvg-rendered captions
 * - Synthesizes or uses custom creator voiceover + broadcast EQ mastering + ducked music bed
 */
export async function renderReelMp4WithFfmpeg(
  params: RenderReelMp4Params
): Promise<RenderReelMp4Result> {
  const ffmpegPath = resolveFfmpegBinary();
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "postlok-ff-"));

  try {
    const rawScenes = (params.scenes || []).slice(0, MAX_VIDEO_SCENE_COUNT);
    if (rawScenes.length === 0 && params.fallbackImageUrl) {
      rawScenes.push({
        sceneNumber: 1,
        imagePrompt: "",
        motionCue: "Ken Burns Cinematic Zoom",
        caption: params.hookOverlay || "",
        voiceoverLine: params.hookOverlay || "",
        imageUrl: params.fallbackImageUrl,
      });
    }

    if (rawScenes.length === 0) {
      throw new Error("No storyboard scenes found to render MP4 Reel.");
    }

    params.onProgress?.(5, "Preparing scene visuals & voiceover audio...");

    const downloadedImages: Array<string | null> = [];
    for (let i = 0; i < rawScenes.length; i += 1) {
      const sc = rawScenes[i];
      const imgPath = path.join(workDir, `scene_${i}.jpg`);
      const ok = await resolveImageToLocalFile(
        sc.imageUrl || params.fallbackImageUrl || "",
        imgPath
      );
      downloadedImages.push(ok ? imgPath : null);
    }

    const firstValidImg = downloadedImages.find((p) => p !== null);
    if (!firstValidImg) {
      throw new Error("Could not load any Cloudflare scene images for FFmpeg.");
    }

    const isHindi = params.language === "Hindi";
    const resolvedSceneTexts = rawScenes.map((sc, i) =>
      resolveSceneCaptionAndVoice(
        sc,
        params.language,
        i === 0 ? params.hookOverlay || "" : ""
      )
    );

    // Optional creator-recorded custom voiceover (takes precedence over AI TTS)
    let customVoicePath: string | undefined;
    let customVoiceDurSec = 0;
    if (params.customVoiceoverDataUrl) {
      const parsed = parseDataUrlToBuffer(params.customVoiceoverDataUrl);
      if (parsed && parsed.buffer.byteLength > 256) {
        customVoicePath = path.join(workDir, `custom_voice.${parsed.ext}`);
        await fs.writeFile(customVoicePath, parsed.buffer);
        customVoiceDurSec = await probeAudioDurationSec(
          ffmpegPath,
          customVoicePath
        );
      }
    }

    let continuousVoicePath: string | undefined;
    let continuousLeadTrimSec = 0;
    let continuousSceneTimings: Array<{ startSec: number; endSec: number }> = [];
    const voicePaths: Array<string | undefined> = [];
    const voiceDurations: number[] = [];

    if (!customVoicePath) {
      params.onProgress?.(
        8,
        `Auto-selecting ${params.language} content voice & synthesizing fluid flow...`
      );
      const continuous = await synthesizeContinuousStoryboardAudio({
        sceneLines: resolvedSceneTexts.map((t) => t.voiceText),
        language: params.language,
        options: {
          narratorVoice: params.narratorVoice,
          narratorPitch: params.narratorPitch,
          voiceSampleDataUrl: params.voiceSampleDataUrl,
          audioMood: params.audioMood,
        },
        probeDurationSec: async (buf) => {
          const probePath = path.join(workDir, `probe_${crypto.randomBytes(3).toString("hex")}.mp3`);
          await fs.writeFile(probePath, buf);
          const dur = await probeAudioDurationSec(ffmpegPath, probePath);
          await fs.rm(probePath, { force: true }).catch(() => { });
          return dur;
        },
      });

      if (continuous && continuous.audioBuffer.byteLength > 256) {
        continuousVoicePath = path.join(workDir, "voice_continuous.mp3");
        await fs.writeFile(continuousVoicePath, continuous.audioBuffer);
        continuousLeadTrimSec = continuous.leadTrimSec;
        continuousSceneTimings = continuous.sceneTimings;
        params.onProgress?.(
          15,
          `Voiceover synced (${continuous.voiceUsed} · ${continuous.totalAudioSec.toFixed(1)}s) -> building kinetic captions...`
        );
      } else {
        for (let i = 0; i < rawScenes.length; i += 1) {
          const spoken = resolvedSceneTexts[i].voiceText;
          let voicePath: string | undefined;
          let dur = 0;
          if (spoken) {
            const audioDataUrl = await synthesizeVoiceoverClip(
              spoken,
              params.language,
              {
                narratorVoice: params.narratorVoice,
                narratorPitch: params.narratorPitch,
                voiceSampleDataUrl: params.voiceSampleDataUrl,
                audioMood: params.audioMood,
              }
            );
            if (audioDataUrl && audioDataUrl.includes(",")) {
              const b64 = audioDataUrl.split(",")[1];
              voicePath = path.join(workDir, `voice_${i}.mp3`);
              await fs.writeFile(voicePath, Buffer.from(b64, "base64"));
              dur = await probeAudioDurationSec(ffmpegPath, voicePath);
            }
          }
          voicePaths.push(voicePath);
          voiceDurations.push(dur);
        }
      }
    }

    const xfadeDur = rawScenes.length > 1 ? 0.45 : 0;
    const accentChoices = ["#fbbf24", "#38bdf8", "#34d399", "#fb7185"];
    const chosenAccent =
      params.accentColor ||
      accentChoices[Math.floor(Math.random() * accentChoices.length)];
    let cursorSec = 0;
    const prepared: PreparedScene[] = [];

    const perSceneCustomDur =
      customVoicePath && customVoiceDurSec > 0
        ? Math.max(1.8, Math.min(7.5, (customVoiceDurSec + 0.3) / rawScenes.length))
        : 0;

    for (let i = 0; i < rawScenes.length; i += 1) {
      const sc = rawScenes[i];
      const isLast = i === rawScenes.length - 1;
      const contTiming = continuousSceneTimings[i];
      const vDur = continuousVoicePath && contTiming
        ? Math.max(0.5, contTiming.endSec - contTiming.startSec)
        : customVoicePath
          ? perSceneCustomDur
          : voiceDurations[i];

      const basePlaySec = continuousVoicePath && contTiming
        ? Math.max(1.1, contTiming.endSec - contTiming.startSec + (isLast ? 0.22 : 0))
        : customVoicePath
          ? perSceneCustomDur || 2.8
          : vDur > 0
            ? Math.max(1.5, Math.min(6.0, vDur + 0.05))
            : 2.6;
      const clipDurSec = basePlaySec + (!isLast ? xfadeDur : 0);
      const startSec = cursorSec;
      const endSec = startSec + basePlaySec;
      cursorSec = endSec;

      prepared.push({
        index: i,
        imagePath: downloadedImages[i] || firstValidImg,
        caption: resolvedSceneTexts[i].captionText,
        highlightWord: sc.highlightWord || "",
        voiceoverLine: resolvedSceneTexts[i].voiceText,
        voicePath: customVoicePath || continuousVoicePath ? undefined : voicePaths[i],
        voiceDurationSec: vDur,
        basePlaySec,
        clipDurSec,
        startSec,
        endSec,
      });
    }

    const totalDurationSec = Number(cursorSec.toFixed(3));
    const voiceoverCount = customVoicePath || continuousVoicePath
      ? 1
      : prepared.filter((p) => Boolean(p.voicePath)).length;
    const captionStyle: CaptionStyle = params.captionStyle || "typing";

    const scrimPath = path.join(workDir, "scrim.png");
    buildBottomScrimPng(scrimPath);

    const phraseEvents: KineticPhraseEvent[] = [];
    for (let i = 0; i < prepared.length; i += 1) {
      const sc = prepared[i];
      phraseEvents.push(
        ...buildScenePhraseEvents({
          sceneIndex: i,
          text: sc.caption,
          startSec: sc.startSec,
          endSec: sc.endSec,
          voiceDurationSec: sc.voiceDurationSec,
          highlightHint: sc.highlightWord,
          isHindi,
          isFinalScene: i === prepared.length - 1,
          totalDurationSec,
        })
      );
    }

    const topHookText = cleanCaptionDisplayText(
      params.hookOverlay || prepared[0]?.caption || ""
    );
    const topHookEndSec = Number(
      Math.min(4.0, Math.max(2.4, totalDurationSec * 0.36)).toFixed(3)
    );

    const assPath = path.join(workDir, "captions.ass");
    const { fontsDir, hasTopHook } = buildKineticAssCaptionsFile({
      events: phraseEvents,
      topHookText,
      topHookEndSec,
      accentColor: chosenAccent,
      captionStyle,
      outputPath: assPath,
    });

    params.onProgress?.(
      18,
      `Encoding ${prepared.length}-scene 9:16 MP4 (${phraseEvents.length} animated caption phrases)...`
    );

    const args: string[] = ["-y"];

    // Inputs 0 .. N-1 : Scene image clips
    for (const sc of prepared) {
      args.push("-loop", "1", "-t", sc.clipDurSec.toFixed(3), "-i", sc.imagePath);
    }

    // Input N : Persistent bottom contrast scrim
    const scrimInputIdx = prepared.length;
    args.push("-i", scrimPath);

    let nextInputIdx = scrimInputIdx + 1;

    // Optional custom voiceover OR single continuous Edge Narration OR per-scene clips
    let customVoiceInputIdx: number | null = null;
    let continuousVoiceInputIdx: number | null = null;
    const voiceInputIndices: Array<{ sc: PreparedScene; inputIdx: number }> = [];
    if (customVoicePath) {
      args.push("-i", customVoicePath);
      customVoiceInputIdx = nextInputIdx;
      nextInputIdx += 1;
    } else if (continuousVoicePath) {
      if (continuousLeadTrimSec > 0) {
        args.push("-ss", continuousLeadTrimSec.toFixed(3));
      }
      args.push("-i", continuousVoicePath);
      continuousVoiceInputIdx = nextInputIdx;
      nextInputIdx += 1;
    } else {
      for (const sc of prepared) {
        if (sc.voicePath) {
          args.push("-i", sc.voicePath);
          voiceInputIndices.push({ sc, inputIdx: nextInputIdx });
          nextInputIdx += 1;
        }
      }
    }

    // Optional bundled royalty-free mood music loop
    const moodMusicFile = resolveOptionalMoodMusicFile(params.audioMood);
    let musicInputIdx: number | null = null;
    if (moodMusicFile) {
      args.push("-stream_loop", "-1", "-t", totalDurationSec.toFixed(3), "-i", moodMusicFile);
      musicInputIdx = nextInputIdx;
      nextInputIdx += 1;
    }

    const filterParts: string[] = [];

    // 2A. Animate each scene with randomly shuffled eased camera motions
    const fps = 30;
    const shuffledMotions = shuffleArray([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const sc of prepared) {
      const frames = Math.max(30, Math.round(sc.clipDurSec * fps));
      const zp = getZoompanExpression(
        shuffledMotions[sc.index % shuffledMotions.length],
        frames
      );
      filterParts.push(
        `[${sc.index}:v]scale=1440:2560:flags=lanczos:force_original_aspect_ratio=increase,crop=1440:2560,setsar=1,zoompan=${zp}:d=${frames}:s=720x1280:fps=${fps},unsharp=5:5:0.75:5:5:0.0,setpts=PTS-STARTPTS,format=yuv420p[sv_${sc.index}]`
      );
    }

    // 2B. Chain scenes via diverse transitions
    const transitionPool = shuffleArray([
      "smoothleft",
      "smoothright",
      "smoothup",
      "smoothdown",
      "wipeleft",
      "wiperight",
      "slideleft",
      "slideright",
      "circleopen",
      "radial",
      "hblur",
      "dissolve",
      "diagtl",
      "diagtr",
      "horzopen",
      "vertopen",
    ]);
    const cutOffsets: number[] = [];
    let prevVideoLabel = "sv_0";
    if (prepared.length > 1) {
      let runningOffset = 0;
      for (let i = 1; i < prepared.length; i += 1) {
        runningOffset += prepared[i - 1].basePlaySec;
        cutOffsets.push(runningOffset);
        const outLabel = `xf_${i}`;
        const tr = transitionPool[(i - 1) % transitionPool.length];
        filterParts.push(
          `[${prevVideoLabel}][sv_${i}]xfade=transition=${tr}:duration=${xfadeDur.toFixed(2)}:offset=${runningOffset.toFixed(3)}[${outLabel}]`
        );
        prevVideoLabel = outLabel;
      }
    }

    // 2B-2. Film color grade + subtle cut optical bloom + vignette + sleek top Reels progress bar
    const bloomExpr =
      cutOffsets.length > 0
        ? cutOffsets
          .map(
            (c) => `0.055*exp(-pow((t-${(c + xfadeDur * 0.45).toFixed(3)})/0.11,2))`
          )
          .join("+")
        : "0";
    const colorGrades = [
      { contrast: 1.07, saturation: 1.16, baseBright: 0.008, cb: "colorbalance=rs=0.03:gs=0.01:bs=-0.02," },
      { contrast: 1.08, saturation: 1.12, baseBright: -0.004, cb: "colorbalance=rs=-0.01:gs=0.01:bs=0.03," },
      { contrast: 1.06, saturation: 1.18, baseBright: 0.01, cb: "" },
      { contrast: 1.08, saturation: 1.18, baseBright: 0.004, cb: "colorbalance=rs=0.035:bs=-0.025," },
    ];
    const g = colorGrades[Math.floor(Math.random() * colorGrades.length)];
    const hexColorForDrawbox = chosenAccent.replace("#", "0x");
    const topAccentRule = hasTopHook
      ? `,drawbox=x=(iw-320)/2:y=42:w=320:h=5:color=${hexColorForDrawbox}@0.96:t=fill:enable='between(t,0.03,${Math.max(0.6, topHookEndSec - 0.18).toFixed(2)})'`
      : "";
    filterParts.push(
      `[${prevVideoLabel}]${g.cb}eq=contrast=${g.contrast}:saturation=${g.saturation}:brightness='${g.baseBright}+${bloomExpr}':eval=frame,vignette=angle=PI/5:mode=forward,drawbox=x=0:y=0:w=iw:h=5:color=0xffffff@0.18:t=fill,drawbox=x=0:y=0:w='max(4,iw*min(1,t/${totalDurationSec.toFixed(3)}))':h=5:color=${hexColorForDrawbox}@0.92:t=fill${topAccentRule}[graded_v]`
    );
    prevVideoLabel = "graded_v";

    // 2C. Apply soft top & bottom cinema scrim, then burn HarfBuzz-shaped big animated ASS captions + Top Hook
    const hasCaptions = phraseEvents.length > 0 || hasTopHook;
    const scrimOutLabel = hasCaptions ? "scrimmed_v" : "final_v";
    filterParts.push(
      `[${prevVideoLabel}][${scrimInputIdx}:v]overlay=0:0[${scrimOutLabel}]`
    );
    prevVideoLabel = scrimOutLabel;

    if (hasCaptions) {
      const assFilter = fontsDir
        ? `ass='${escapeFfmpegFilterPath(assPath)}':fontsdir='${escapeFfmpegFilterPath(fontsDir)}'`
        : `ass='${escapeFfmpegFilterPath(assPath)}'`;
      filterParts.push(`[${prevVideoLabel}]${assFilter}[final_v]`);
      prevVideoLabel = "final_v";
    }

    // 2D. Broadcast Studio Vocal Mastering + Mood Music Bed + Sidechain Auto-Ducking
    const hasVoice =
      customVoiceInputIdx !== null ||
      continuousVoiceInputIdx !== null ||
      voiceInputIndices.length > 0;

    // Build music bed (real CC0 mp3 in backend/assets/audio/ if present, else warm chord pad)
    if (musicInputIdx !== null) {
      filterParts.push(
        `[${musicInputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${hasVoice ? "0.20" : "0.35"},afade=t=in:st=0:d=0.5,afade=t=out:st=${Math.max(0.5, totalDurationSec - 0.8).toFixed(3)}:d=0.8[music_bed]`
      );
    } else {
      const moodLow = (params.audioMood || "").toLowerCase();
      const rootHz = moodLow.includes("inspir")
        ? 130.81
        : moodLow.includes("upbeat")
          ? 146.83
          : 110;
      const padVol = hasVoice ? "0.011" : "0.026";
      filterParts.push(
        `aevalsrc='${padVol}*(1+0.12*sin(2*PI*0.22*t))*(0.52*sin(2*PI*${rootHz}*t)+0.32*sin(2*PI*${(rootHz * 1.498).toFixed(2)}*t)+0.18*sin(2*PI*${(rootHz * 1.995).toFixed(2)}*t))':s=44100:d=${totalDurationSec.toFixed(3)},aformat=sample_fmts=fltp:channel_layouts=stereo,lowpass=f=320,afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0.5, totalDurationSec - 0.9).toFixed(3)}:d=0.9[music_bed]`
      );
    }

    // Build optional subtle cinematic whoosh SFX at scene transitions
    const sfxLabels: string[] = [];
    if (cutOffsets.length > 0) {
      cutOffsets.slice(0, 8).forEach((cutSec, k) => {
        const delayMs = Math.max(0, Math.round((cutSec - 0.12) * 1000));
        const sfxLabel = `sfx_${k}`;
        filterParts.push(
          `anoisesrc=d=0.34:c=pink:r=44100:a=0.14,aformat=sample_fmts=fltp:channel_layouts=stereo,highpass=f=220,lowpass=f=1450,afade=t=in:st=0:d=0.14,afade=t=out:st=0.14:d=0.20,volume=0.075,adelay=${delayMs}|${delayMs}[${sfxLabel}]`
        );
        sfxLabels.push(`[${sfxLabel}]`);
      });
    }

    if (hasVoice) {
      // Studio Podcast Broadcast Chain: warm chest resonance (145Hz), de-nasal/de-box cuts (360Hz, 1150Hz),
      // natural presence (2650Hz), de-ess & HF metallic shimmer control (5.8kHz cut + 10.8kHz smooth LP),
      // tiny 12ms acoustic room reflection so voice sounds human-recorded, plus punchy broadcast compression
      const studioVocalEq =
        "aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,highpass=f=75,equalizer=f=145:width_type=o:width=1.2:g=3.2,equalizer=f=360:width_type=o:width=1.1:g=-2.4,equalizer=f=1150:width_type=o:width=1.0:g=-1.6,equalizer=f=2650:width_type=o:width=1.2:g=1.4,equalizer=f=5800:width_type=o:width=1.0:g=-2.8,lowpass=f=10800,aecho=0.85:0.9:12:0.10,acompressor=threshold=-17dB:ratio=3.0:attack=6:release=85:makeup=3.2";
      const trimAndVocalEq = `silenceremove=start_periods=1:start_silence=0.01:start_threshold=-42dB:stop_periods=-1:stop_silence=0.05:stop_threshold=-42dB,${studioVocalEq}`;

      if (customVoiceInputIdx !== null) {
        filterParts.push(
          `[${customVoiceInputIdx}:a]${trimAndVocalEq},afade=t=in:st=0:d=0.03,adelay=40|40[voice_bus]`
        );
      } else if (continuousVoiceInputIdx !== null) {
        filterParts.push(
          `[${continuousVoiceInputIdx}:a]${studioVocalEq},afade=t=in:st=0:d=0.03,adelay=30|30[voice_bus]`
        );
      } else {
        const vaLabels: string[] = [];
        voiceInputIndices.forEach(({ sc, inputIdx }, k) => {
          const delayMs = Math.max(0, Math.round((sc.startSec + 0.02) * 1000));
          const label = `va_${k}`;
          filterParts.push(
            `[${inputIdx}:a]${trimAndVocalEq},afade=t=in:st=0:d=0.02,adelay=${delayMs}|${delayMs}[${label}]`
          );
          vaLabels.push(`[${label}]`);
        });

        if (vaLabels.length === 1) {
          filterParts.push(`${vaLabels[0]}anull[voice_bus]`);
        } else {
          filterParts.push(
            `${vaLabels.join("")}amix=inputs=${vaLabels.length}:duration=longest:normalize=0[voice_bus]`
          );
        }
      }

      // Split voice bus to sidechain-duck the music bed cleanly without sluggish pumping
      filterParts.push(`[voice_bus]asplit=2[voice_main][voice_sc]`);
      filterParts.push(
        `[music_bed][voice_sc]sidechaincompress=threshold=0.022:ratio=5.0:attack=12:release=170[ducked_music]`
      );
      const finalInputs = ["[voice_main]", "[ducked_music]", ...sfxLabels];
      filterParts.push(
        `${finalInputs.join("")}amix=inputs=${finalInputs.length}:duration=longest:normalize=0,alimiter=limit=0.95[final_a]`
      );
    } else if (sfxLabels.length > 0) {
      const finalInputs = ["[music_bed]", ...sfxLabels];
      filterParts.push(
        `${finalInputs.join("")}amix=inputs=${finalInputs.length}:duration=longest:normalize=0,alimiter=limit=0.95[final_a]`
      );
    } else {
      filterParts.push(`[music_bed]alimiter=limit=0.95[final_a]`);
    }

    const outputPath = path.join(workDir, `reel_${crypto.randomBytes(4).toString("hex")}.mp4`);

    args.push(
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[final_v]",
      "-map",
      "[final_a]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "17",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-movflags",
      "+faststart",
      "-t",
      totalDurationSec.toFixed(3),
      outputPath
    );

    await runFfmpegWithProgress(ffmpegPath, args, totalDurationSec, (pct) => {
      const mapped = 20 + Math.round(pct * 0.75);
      params.onProgress?.(
        mapped,
        `FFmpeg rendering 9:16 MP4 video + mastered audio (${pct}%)...`
      );
    });

    const mp4Buffer = await fs.readFile(outputPath);
    if (!mp4Buffer || mp4Buffer.byteLength < 4096) {
      throw new Error("FFmpeg produced an invalid or empty MP4 file.");
    }

    params.onProgress?.(98, "Saving final 9:16 MP4 Reel...");
    const stored = await saveGeneratedVideo({
      buffer: mp4Buffer,
      prefix: params.postId ? `reel-${params.postId.slice(-6)}` : "postlok-reel",
    });

    params.onProgress?.(100, "FFmpeg 9:16 MP4 Reel ready!");

    return {
      videoUrl: stored.url,
      localPath: stored.localPath,
      durationSec: Math.round(totalDurationSec * 10) / 10,
      sceneCount: prepared.length,
      voiceoverCount,
      sizeBytes: mp4Buffer.byteLength,
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => { });
  }
}
