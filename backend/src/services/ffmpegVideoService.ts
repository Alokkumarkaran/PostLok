import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Resvg } from "@resvg/resvg-js";
import ffmpegStatic from "ffmpeg-static";
import { resolveBackendRoot, resolvePublicFilePath } from "../config/paths";
import type {
  CaptionStyle,
  ContentLanguage,
  VideoMotionStyle,
} from "../shared/constants";
import type { VideoSceneDTO } from "../shared/types";
import { saveGeneratedVideo } from "./storageService";
import { synthesizeVoiceoverClip } from "./ttsService";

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

interface CaptionBeat {
  sceneIndex: number;
  text: string;
  revealCount: number;
  focusWord: string;
  winStart: number;
  winEnd: number;
  animateSlide: boolean;
  overlayPath: string;
  targetY: number;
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
 * Splits a scene's spoken caption line into strictly non-overlapping rhythmic phrases,
 * and (when captionStyle is "typing" or "clean") subdivides each phrase into progressive
 * word-by-word reveal steps synced to the voiceover duration.
 */
function splitIntoDynamicBeats(params: {
  sceneIndex: number;
  text: string;
  startSec: number;
  endSec: number;
  voiceDurationSec: number;
  highlightHint: string;
  isHindi: boolean;
  isFinalScene: boolean;
  totalDurationSec: number;
  captionStyle: CaptionStyle;
}): Array<Omit<CaptionBeat, "overlayPath" | "targetY">> {
  const words = cleanCaptionDisplayText(params.text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const maxCharsPerPhrase = params.isHindi ? 20 : 19;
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

  // Actual voice end within scene so typing finishes right when narrator finishes the last word
  const voiceSpan =
    params.voiceDurationSec > 0
      ? Math.min(totalSceneSpan, Math.max(0.45, params.voiceDurationSec))
      : totalSceneSpan;
  const speechEnd = Math.min(sceneWindowEnd, sceneWindowStart + voiceSpan);

  const phraseWeights = phrases.map((p) => Math.max(4, p.join(" ").length));
  const totalPhraseWeight = phraseWeights.reduce((sum, w) => sum + w, 0);

  const outBeats: Array<Omit<CaptionBeat, "overlayPath" | "targetY">> = [];
  let phraseCursor = sceneWindowStart;

  phrases.forEach((pWords, pIdx) => {
    const isLastPhrase = pIdx === phrases.length - 1;
    const pShare = totalSceneSpan * (phraseWeights[pIdx] / totalPhraseWeight);
    const phraseStart = phraseCursor;
    const phraseEnd = isLastPhrase
      ? sceneWindowEnd
      : Number((phraseStart + pShare).toFixed(3));
    phraseCursor = phraseEnd;

    const phraseText = pWords.join(" ");
    const phraseFocus = pickBeatFocusWord(
      phraseText,
      params.highlightHint,
      params.isHindi
    );

    if (params.captionStyle === "pill" || pWords.length <= 1) {
      outBeats.push({
        sceneIndex: params.sceneIndex,
        text: phraseText,
        revealCount: pWords.length,
        focusWord: phraseFocus,
        winStart: Number(phraseStart.toFixed(3)),
        winEnd: Number(Math.max(phraseStart + 0.25, phraseEnd).toFixed(3)),
        animateSlide: true,
      });
      return;
    }

    // Progressive word-by-word typing reveal synced to spoken phrase window
    const phraseSpan = Math.max(0.24, phraseEnd - phraseStart);
    const activeSpeechSpan = isLastPhrase
      ? Math.max(0.24, Math.min(phraseSpan, speechEnd - phraseStart))
      : phraseSpan;
    const wordWeights = pWords.map((w) => Math.max(2, w.length));
    const totalWordWeight = wordWeights.reduce((sum, w) => sum + w, 0);

    let wCursor = phraseStart;
    pWords.forEach((word, wIdx) => {
      const isLastWord = wIdx === pWords.length - 1;
      const wShare =
        activeSpeechSpan * (wordWeights[wIdx] / totalWordWeight);
      const stepStart = wCursor;
      const stepEnd = isLastWord
        ? phraseEnd
        : Number((stepStart + wShare).toFixed(3));
      wCursor = stepEnd;

      outBeats.push({
        sceneIndex: params.sceneIndex,
        text: phraseText,
        revealCount: wIdx + 1,
        focusWord: isLastWord ? phraseFocus : word,
        winStart: Number(stepStart.toFixed(3)),
        winEnd: Number(Math.max(stepStart + 0.1, stepEnd).toFixed(3)),
        animateSlide: wIdx === 0,
      });
    });
  });

  return outBeats;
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

function resolveFontConfig(preferDevanagari: boolean): {
  fontFiles: string[];
  loadSystemFonts: boolean;
  familyName: string;
} {
  const candidates = [
    "C:\\Windows\\Fonts\\Nirmala.ttc",
    "C:\\Windows\\Fonts\\seguibl.ttf",
    "C:\\Windows\\Fonts\\seguisb.ttf",
    "/usr/share/fonts/noto/NotoSansDevanagari-Bold.ttf",
    "/usr/share/fonts/noto/NotoSansDevanagari-Regular.ttf",
    "/usr/share/fonts/noto/NotoSans-Black.ttf",
    "/usr/share/fonts/noto/NotoSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  ];
  const existing = candidates.filter((p) => fsSync.existsSync(p));
  const hasNirmala = existing.some((p) => p.toLowerCase().includes("nirmala"));
  const hasSegoeBlack = existing.some((p) => p.toLowerCase().includes("seguibl"));

  const familyName = preferDevanagari
    ? hasNirmala
      ? "Nirmala UI, Noto Sans Devanagari, Segoe UI Black, DejaVu Sans, sans-serif"
      : "Noto Sans Devanagari, Nirmala UI, DejaVu Sans, sans-serif"
    : hasSegoeBlack
      ? "Segoe UI Black, Noto Sans, DejaVu Sans, Nirmala UI, sans-serif"
      : "Noto Sans, DejaVu Sans, Nirmala UI, sans-serif";

  return {
    fontFiles: existing,
    loadSystemFonts: existing.length === 0,
    familyName,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function wrapCaptionText(text: string, maxCharsPerLine = 17, maxLines = 2): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2 && text.length <= maxCharsPerLine + 2) {
    return [words.join(" ")];
  }
  const lines: string[] = [];
  let current = "";

  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (test.length <= maxCharsPerLine) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function renderDynamicBeatTspans(params: {
  line: string;
  wordOffset: number;
  totalPhraseWords: number;
  revealCount: number;
  focusWord: string;
  focusColor: string;
  baseFontSize: number;
  isDevanagari: boolean;
}): { markup: string; wordsRendered: number } {
  const {
    line,
    wordOffset,
    totalPhraseWords,
    revealCount,
    focusWord,
    focusColor,
    baseFontSize,
    isDevanagari,
  } = params;

  const cleanFocus = focusWord
    .trim()
    .toLowerCase()
    .replace(/[.,!?।"'`~:;()]/g, "");

  const tokens = line.split(/(\s+)/);
  let addGapDx = 0;
  let localWordIdx = 0;
  const isFinalStep = revealCount >= totalPhraseWords;

  const markup = tokens
    .map((tok) => {
      if (!tok.trim()) {
        addGapDx = isDevanagari ? 14 : 6;
        return `<tspan fill="#ffffff" fill-opacity="0" stroke-opacity="0" font-size="${baseFontSize}" xml:space="preserve"> </tspan>`;
      }

      const globalWordIdx = wordOffset + localWordIdx;
      localWordIdx += 1;

      const dxAttr = addGapDx > 0 ? ` dx="${addGapDx}"` : "";
      addGapDx = 0;

      // Unrevealed upcoming word: invisible placeholder so phrase box never shifts
      if (globalWordIdx >= revealCount) {
        return `<tspan${dxAttr} fill="#ffffff" fill-opacity="0" stroke-opacity="0" font-weight="800">${escapeXml(tok)}</tspan>`;
      }

      const stripped = tok
        .trim()
        .toLowerCase()
        .replace(/[.,!?।"'`~:;()]/g, "");
      const isFocusMatch = isFinalStep
        ? Boolean(cleanFocus) &&
          stripped.length > 0 &&
          (cleanFocus === stripped ||
            cleanFocus.split(/\s+/).includes(stripped) ||
            (cleanFocus.length >= 3 && stripped.includes(cleanFocus)))
        : globalWordIdx === revealCount - 1;

      if (isFocusMatch) {
        return `<tspan${dxAttr} fill="${escapeXml(focusColor)}" font-weight="900">${escapeXml(tok)}</tspan>`;
      }
      return `<tspan${dxAttr} fill="#ffffff" font-weight="800">${escapeXml(tok)}</tspan>`;
    })
    .join("");

  return { markup, wordsRendered: localWordIdx };
}

/**
 * Renders one persistent soft bottom gradient scrim PNG (720x1280) placed once
 * behind dynamic captions so text never flickers and always stays legible.
 */
function buildBottomScrimPng(outputPath: string): void {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280">
  <defs>
    <linearGradient id="proBottomScrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#05070e" stop-opacity="0" />
      <stop offset="55%" stop-color="#05070e" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#05070e" stop-opacity="0.62" />
    </linearGradient>
  </defs>
  <rect x="0" y="680" width="720" height="600" fill="url(#proBottomScrim)" />
</svg>`;
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: 720 } });
  fsSync.writeFileSync(outputPath, resvg.render().asPng());
}

/**
 * Pro-Level Dynamic Caption Card Renderer (Resvg cropped 720 x cardHeight PNG):
 * - Measures full phrase bounding box first so capsule dimensions stay rock-steady across typing frames
 * - Bold stroke+fill outline (`paint-order="stroke fill"`) for 100% razor-sharp legibility
 * - Supports "typing" (voice-synced progressive word reveal), "pill" (phrase pop), and "clean" (floating outline)
 */
function buildDynamicBeatOverlayPng(params: {
  sceneIndex: number;
  beatIndex: number;
  text: string;
  revealCount: number;
  focusWord: string;
  accentColor: string;
  captionStyle: CaptionStyle;
  outputPath: string;
}): { cardHeight: number; targetY: number } {
  const width = 720;
  const allWords = params.text.trim().split(/\s+/).filter(Boolean);
  const totalPhraseWords = allWords.length;
  const visibleWords = allWords.slice(0, Math.max(1, params.revealCount));
  const visibleText = visibleWords.join(" ");
  const isFinalReveal = visibleWords.length >= totalPhraseWords;

  const isDevanagari = hasDevanagariScript(visibleText || params.text);
  const fontCfg = resolveFontConfig(isDevanagari);

  const safeAccent = /^#[0-9a-f]{6}$/i.test(params.accentColor)
    ? params.accentColor
    : "#fbbf24";
  const focusColor =
    safeAccent.toLowerCase() === "#6366f1" ? "#fbbf24" : safeAccent;

  const isOpeningHook = params.sceneIndex === 0 && params.beatIndex === 0;
  let fontSize = isOpeningHook ? (isDevanagari ? 48 : 50) : (isDevanagari ? 44 : 46);
  let maxChars = isDevanagari ? 20 : 21;
  let lines = wrapCaptionText(visibleText, maxChars, 2);
  const strokeW = params.captionStyle === "clean" ? 13 : 10;

  const buildTextMarkup = (
    textLines: string[],
    fSize: number,
    anchorY: number
  ): string => {
    const lineHeight = Math.round(fSize * (isDevanagari ? 1.52 : 1.32));
    let wordOffset = 0;
    return textLines
      .map((line, lIdx) => {
        const y = anchorY + lIdx * lineHeight;
        const { markup, wordsRendered } = renderDynamicBeatTspans({
          line,
          wordOffset,
          totalPhraseWords: isFinalReveal ? visibleWords.length : visibleWords.length + 1,
          revealCount: visibleWords.length,
          focusWord: params.focusWord,
          focusColor,
          baseFontSize: fSize,
          isDevanagari,
        });
        wordOffset += wordsRendered;
        return `<text x="${width / 2}" y="${y}" text-anchor="middle" xml:space="preserve" font-family="${escapeXml(fontCfg.familyName)}" font-size="${fSize}" font-weight="800" stroke="#05070d" stroke-width="${strokeW}" stroke-linejoin="round" paint-order="stroke fill">${markup}</text>`;
      })
      .join("\n");
  };

  let bbox: { x: number; y: number; width: number; height: number } | null = null;
  const probeY = 120;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const probeGroup = buildTextMarkup(lines, fontSize, probeY);
    const probeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="420" viewBox="0 0 ${width} 420">${probeGroup}</svg>`;
    const probe = new Resvg(probeSvg, {
      fitTo: { mode: "width", value: width },
      font: {
        fontFiles: fontCfg.fontFiles,
        loadSystemFonts: fontCfg.loadSystemFonts,
      },
    });
    const measured = probe.getBBox();
    if (measured && measured.width > width - 110 && attempt < 2) {
      maxChars = Math.max(12, maxChars - 3);
      fontSize = Math.max(34, fontSize - 5);
      lines = wrapCaptionText(visibleText, maxChars, 2);
      continue;
    }
    bbox = measured ?? null;
    break;
  }

  const boxW = bbox
    ? Math.min(width - 44, Math.max(140, Math.round(bbox.width + 68)))
    : 380;
  const boxX = Math.round((width - boxW) / 2);
  const padTop = isDevanagari ? 32 : 30;
  const padBottom = isDevanagari ? 26 : 24;
  const rawTextH = bbox ? Math.round(bbox.height) : fontSize;
  const boxH = rawTextH + padTop + padBottom;
  const outerPadTop = 18;
  const outerPadBottom = 26;
  const cardHeight = boxH + outerPadTop + outerPadBottom;
  const boxY = outerPadTop;

  const measuredTop = bbox ? bbox.y : probeY - fontSize * 0.8;
  const desiredTop = boxY + padTop;
  const shiftY = Math.round(desiredTop - measuredTop);
  const shiftedTextGroup = buildTextMarkup(
    lines,
    fontSize,
    probeY + shiftY
  );

  const barW = Math.min(72, Math.round(boxW * 0.22));
  const barX = Math.round((width - barW) / 2);

  const cardBackdrop =
    params.captionStyle === "clean"
      ? ""
      : `<g filter="url(#cardDropShadow)">
    <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="24" fill="rgba(6, 9, 18, 0.84)" stroke="rgba(255, 255, 255, 0.24)" stroke-width="1.6" />
  </g>
  <rect x="${barX}" y="${boxY + 7}" width="${barW}" height="4" rx="2" fill="${escapeXml(focusColor)}" />`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${cardHeight}" viewBox="0 0 ${width} ${cardHeight}">
  <defs>
    <filter id="cardDropShadow" x="-12%" y="-18%" width="124%" height="145%">
      <feDropShadow dx="0" dy="10" stdDeviation="11" flood-color="#000000" flood-opacity="0.58" />
    </filter>
  </defs>
  ${cardBackdrop}
  <g${params.captionStyle === "clean" ? ' filter="url(#cardDropShadow)"' : ""}>
    ${shiftedTextGroup}
  </g>
</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: {
      fontFiles: fontCfg.fontFiles,
      loadSystemFonts: fontCfg.loadSystemFonts,
    },
  });
  fsSync.writeFileSync(params.outputPath, resvg.render().asPng());

  // Place cleanly in Creator Safe Zone (~67% vertical position, clear of bottom Reels UI)
  const targetY = Math.max(
    180,
    Math.min(1280 - cardHeight - 230, Math.round(1280 * 0.67 - cardHeight / 2))
  );
  return { cardHeight, targetY };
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
    // ffmpeg -i <file> exits non-zero when no output is specified, writing stream metadata to stderr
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
  // Smooth cubic ease-out curve (`1 - (1 - t)^2.4`) for fluid pro-edited motion
  const ease = `(1-pow(1-on/${f},2.4))`;
  switch (motionPattern % 10) {
    case 0:
      // Smooth eased push-in toward center
      return `z='1.02+0.085*${ease}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    case 1:
      // Crisp pull-back reveal with subtle ease-out settle
      return `z='1.105-0.085*${ease}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
    case 2:
      // Smooth eased left-to-right horizontal pan
      return `z='1.08':x='(iw-iw/zoom)*${ease}':y='(ih-ih/zoom)/2'`;
    case 3:
      // Smooth eased right-to-left horizontal pan
      return `z='1.08':x='(iw-iw/zoom)*(1-${ease})':y='(ih-ih/zoom)/2'`;
    case 4:
      // Diagonal drift with gentle zoom swell
      return `z='1.05+0.045*${ease}':x='(iw-iw/zoom)*${ease}':y='(ih-ih/zoom)*(0.2+0.6*${ease})'`;
    case 5:
      // Diagonal reverse lift with subtle zoom pull
      return `z='1.095-0.045*${ease}':x='(iw-iw/zoom)*(1-${ease})':y='(ih-ih/zoom)*(0.8-0.6*${ease})'`;
    case 6:
      // Upward vertical pedestal reveal
      return `z='1.07':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(0.75-0.45*${ease})'`;
    case 7:
      // Downward vertical tilt reveal
      return `z='1.07':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(0.25+0.45*${ease})'`;
    case 8:
      // Gentle cinematic breath zoom-in + slight lateral float
      return `z='1.03+0.065*${ease}':x='(iw-iw/zoom)*(0.35+0.3*${ease})':y='ih/2-(ih/zoom/2)'`;
    case 9:
    default:
      // Energetic punch-out + horizontal counter-slide
      return `z='1.09-0.055*${ease}':x='(iw-iw/zoom)*(0.65-0.3*${ease})':y='ih/2-(ih/zoom/2)'`;
  }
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

/**
 * Generates an animated 9:16 MP4 Reel video on the server using FFmpeg:
 * - Combines all 4-5 distinct Cloudflare scene images
 * - Applies smooth 30 FPS Ken Burns motion + xfade transitions
 * - Overlays crisp Resvg-rendered Hindi/English story progress & captions
 * - Synthesizes & muxes scene-synced voiceover MP3 + warm ambient background audio
 */
export async function renderReelMp4WithFfmpeg(
  params: RenderReelMp4Params
): Promise<RenderReelMp4Result> {
  const ffmpegPath = resolveFfmpegBinary();
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pulsecraft-ff-"));

  try {
    const rawScenes = (params.scenes || []).slice(0, 5);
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

    // Step 1: Resolve all scene images onto temp disk + synthesize TTS MP3s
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

    const voicePaths: Array<string | undefined> = [];
    const voiceDurations: number[] = [];

    for (let i = 0; i < rawScenes.length; i += 1) {
      const spoken = resolvedSceneTexts[i].voiceText;
      let voicePath: string | undefined;
      let dur = 0;
      if (spoken) {
        const audioDataUrl = await synthesizeVoiceoverClip(
          spoken,
          params.language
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

    const xfadeDur = rawScenes.length > 1 ? 0.58 : 0;
    const accentChoices = ["#fbbf24", "#38bdf8", "#34d399", "#fb7185"];
    const chosenAccent =
      params.accentColor ||
      accentChoices[Math.floor(Math.random() * accentChoices.length)];
    let cursorSec = 0;
    const prepared: PreparedScene[] = [];

    for (let i = 0; i < rawScenes.length; i += 1) {
      const sc = rawScenes[i];
      const vDur = voiceDurations[i];
      const basePlaySec =
        vDur > 0 ? Math.max(2.3, Math.min(6.2, vDur + 0.24)) : 2.8;
      const clipDurSec = basePlaySec + (i < rawScenes.length - 1 ? xfadeDur : 0);
      const startSec = cursorSec;
      const endSec = startSec + basePlaySec;
      cursorSec = endSec;

      prepared.push({
        index: i,
        imagePath: downloadedImages[i] || firstValidImg,
        caption: resolvedSceneTexts[i].captionText,
        highlightWord: sc.highlightWord || "",
        voiceoverLine: resolvedSceneTexts[i].voiceText,
        voicePath: voicePaths[i],
        voiceDurationSec: vDur,
        basePlaySec,
        clipDurSec,
        startSec,
        endSec,
      });
    }

    const totalDurationSec = Number(cursorSec.toFixed(3));
    const voiceoverCount = prepared.filter((p) => Boolean(p.voicePath)).length;
    const captionStyle: CaptionStyle = params.captionStyle || "typing";

    // Step 1B: Render soft bottom scrim + strictly non-overlapping dynamic caption beats
    const scrimPath = path.join(workDir, "scrim.png");
    buildBottomScrimPng(scrimPath);

    const captionBeats: CaptionBeat[] = [];
    for (let i = 0; i < prepared.length; i += 1) {
      const sc = prepared[i];
      const rawBeats = splitIntoDynamicBeats({
        sceneIndex: i,
        text: sc.caption,
        startSec: sc.startSec,
        endSec: sc.endSec,
        voiceDurationSec: sc.voiceDurationSec,
        highlightHint: sc.highlightWord,
        isHindi,
        isFinalScene: i === prepared.length - 1,
        totalDurationSec,
        captionStyle,
      });

      rawBeats.forEach((b, bIdx) => {
        const beatPath = path.join(workDir, `beat_${captionBeats.length}.png`);
        const { targetY } = buildDynamicBeatOverlayPng({
          sceneIndex: i,
          beatIndex: bIdx,
          text: b.text,
          revealCount: b.revealCount,
          focusWord: b.focusWord,
          accentColor: chosenAccent,
          captionStyle,
          outputPath: beatPath,
        });
        captionBeats.push({
          ...b,
          overlayPath: beatPath,
          targetY,
        });
      });
    }

    // Hard monotonic timeline guard: guarantees <= 1 caption overlay active at every millisecond `t`
    for (let k = 0; k < captionBeats.length; k += 1) {
      const cur = captionBeats[k];
      if (k > 0) {
        const prev = captionBeats[k - 1];
        if (cur.winStart < prev.winEnd) {
          cur.winStart = prev.winEnd;
        }
        if (prev.winEnd > cur.winStart) {
          prev.winEnd = cur.winStart;
        }
      }
      if (cur.winEnd <= cur.winStart) {
        cur.winEnd = Number((cur.winStart + 0.12).toFixed(3));
      }
    }

    params.onProgress?.(
      18,
      `Encoding ${prepared.length}-scene 9:16 MP4 (${captionBeats.length} dynamic caption beats)...`
    );

    // Step 2: Assemble FFmpeg inputs & filter_complex
    const args: string[] = ["-y"];

    // Inputs 0 .. N-1 : Scene image clips
    for (const sc of prepared) {
      args.push("-loop", "1", "-t", sc.clipDurSec.toFixed(3), "-i", sc.imagePath);
    }

    // Input N : Persistent bottom contrast scrim
    const scrimInputIdx = prepared.length;
    args.push("-i", scrimPath);

    // Inputs N+1 .. N+B : Dynamic Resvg CaptionBeat PNG cards
    const firstBeatInputIdx = scrimInputIdx + 1;
    for (const beat of captionBeats) {
      args.push("-i", beat.overlayPath);
    }

    // Inputs N+1+B .. : Spoken MP3 voiceover clips
    const voiceInputIndices: Array<{ sc: PreparedScene; inputIdx: number }> = [];
    let nextInputIdx = firstBeatInputIdx + captionBeats.length;
    for (const sc of prepared) {
      if (sc.voicePath) {
        args.push("-i", sc.voicePath);
        voiceInputIndices.push({ sc, inputIdx: nextInputIdx });
        nextInputIdx += 1;
      }
    }

    const filterParts: string[] = [];

    // 2A. Animate each scene with randomly shuffled eased camera motions & crisp Lanczos supersampling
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

    // 2B. Chain animated scenes via diverse non-repeating editorial video transitions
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

    // 2B-2. Dynamic film color grade + subtle optical transition bloom + soft vignette (visual only, zero sound)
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
    filterParts.push(
      `[${prevVideoLabel}]${g.cb}eq=contrast=${g.contrast}:saturation=${g.saturation}:brightness='${g.baseBright}+${bloomExpr}':eval=frame,vignette=angle=PI/5:mode=forward[graded_v]`
    );
    prevVideoLabel = "graded_v";

    // 2C. Apply soft bottom contrast scrim once, then overlay animated multi-beat captions
    const scrimOutLabel = captionBeats.length > 0 ? "scrimmed_v" : "final_v";
    filterParts.push(
      `[${prevVideoLabel}][${scrimInputIdx}:v]overlay=0:0[${scrimOutLabel}]`
    );
    prevVideoLabel = scrimOutLabel;

    for (let i = 0; i < captionBeats.length; i += 1) {
      const beat = captionBeats[i];
      const ovInputIdx = firstBeatInputIdx + i;
      const outLabel = i === captionBeats.length - 1 ? "final_v" : `ov_${i}`;
      const yExpr = beat.animateSlide
        ? `'${beat.targetY}+max(0\\,1-(t-${beat.winStart.toFixed(3)})/0.11)*18'`
        : `${beat.targetY}`;
      filterParts.push(
        `[${prevVideoLabel}][${ovInputIdx}:v]overlay=0:${yExpr}:enable='gte(t,${beat.winStart.toFixed(3)})*lt(t,${beat.winEnd.toFixed(3)})'[${outLabel}]`
      );
      prevVideoLabel = outLabel;
    }

    // 2D. Studio-mastered human voiceover audio (ZERO synthetic transition beeps/chimes!)
    const audioMixInputs: string[] = [];

    if (voiceInputIndices.length > 0) {
      // Barely-there warm studio room tone underneath voiceover (never buzzing or loud)
      filterParts.push(
        `aevalsrc='0.006*(0.55*sin(2*PI*110*t)+0.3*sin(2*PI*164.81*t))':s=44100:d=${totalDurationSec.toFixed(3)},aformat=sample_fmts=fltp:channel_layouts=stereo,lowpass=f=280,afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0.5, totalDurationSec - 0.8).toFixed(3)}:d=0.8[ambient_bed]`
      );
      audioMixInputs.push("[ambient_bed]");

      voiceInputIndices.forEach(({ sc, inputIdx }, k) => {
        const delayMs = Math.max(0, Math.round((sc.startSec + 0.04) * 1000));
        const label = `va_${k}`;
        filterParts.push(
          `[${inputIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,highpass=f=85,equalizer=f=2400:width_type=o:width=1.2:g=2.4,acompressor=threshold=-16dB:ratio=3:attack=8:release=120:makeup=2.2,afade=t=in:st=0:d=0.04,adelay=${delayMs}|${delayMs}[${label}]`
        );
        audioMixInputs.push(`[${label}]`);
      });
    } else {
      // Subtle warm muted background pad only when no voiceover clips exist
      const harmonicRoots = [110, 130.81, 146.83];
      const rootHz =
        harmonicRoots[Math.floor(Math.random() * harmonicRoots.length)];
      filterParts.push(
        `aevalsrc='0.025*(1+0.12*sin(2*PI*0.25*t))*(0.5*sin(2*PI*${rootHz}*t)+0.35*sin(2*PI*${(rootHz * 1.498).toFixed(2)}*t))':s=44100:d=${totalDurationSec.toFixed(3)},aformat=sample_fmts=fltp:channel_layouts=stereo,lowpass=f=420,afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0.5, totalDurationSec - 1.0).toFixed(3)}:d=1.0[ambient_bed]`
      );
      audioMixInputs.push("[ambient_bed]");
    }

    if (audioMixInputs.length > 1) {
      filterParts.push(
        `${audioMixInputs.join("")}amix=inputs=${audioMixInputs.length}:duration=longest:normalize=0,alimiter=limit=0.95[final_a]`
      );
    } else {
      filterParts.push(`[ambient_bed]anull[final_a]`);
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
        `FFmpeg rendering 9:16 MP4 video + synced audio (${pct}%)...`
      );
    });

    const mp4Buffer = await fs.readFile(outputPath);
    if (!mp4Buffer || mp4Buffer.byteLength < 4096) {
      throw new Error("FFmpeg produced an invalid or empty MP4 file.");
    }

    params.onProgress?.(98, "Saving final 9:16 MP4 Reel...");
    const stored = await saveGeneratedVideo({
      buffer: mp4Buffer,
      prefix: params.postId ? `reel-${params.postId.slice(-6)}` : "pulsecraft-reel",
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
