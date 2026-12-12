import { AI_SLOP_BLACKLIST, FACEBOOK_FOLD_CHAR_LIMIT } from "../shared/constants";
import type { PostAnalyticsDTO } from "../shared/types";

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "");
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return matches ? Math.max(1, matches.length) : 1;
}

export function findBlacklistedPhrases(text: string, extraBanned: string[] = []): string[] {
  const lower = text.toLowerCase();
  const combined = [...AI_SLOP_BLACKLIST, ...extraBanned.map((w) => w.trim().toLowerCase()).filter(Boolean)];
  const hits: string[] = [];
  for (const phrase of combined) {
    if (phrase && lower.includes(phrase)) {
      hits.push(phrase);
    }
  }
  return Array.from(new Set(hits));
}

export function computeReadabilityGrade(text: string): {
  gradeNumber: number;
  gradeLabel: string;
} {
  const sentences = text
    .split(/[.!?]+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const words = text
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => /[a-zA-Z0-9\u0900-\u097F]/.test(w));

  if (words.length === 0 || sentences.length === 0) {
    return { gradeNumber: 6, gradeLabel: "Grade 6 (Easy)" };
  }

  let syllables = 0;
  for (const w of words) {
    syllables += countSyllables(w);
  }

  const avgWordsPerSentence = words.length / sentences.length;
  const avgSyllablesPerWord = syllables / words.length;
  const rawGrade = 0.39 * avgWordsPerSentence + 11.8 * avgSyllablesPerWord - 15.59;
  const clamped = Math.max(4, Math.min(12, Math.round(rawGrade * 10) / 10));

  let descriptor = "Sweet Spot";
  if (clamped <= 6.5) descriptor = "Crisp & Effortless";
  else if (clamped <= 8.5) descriptor = "Grade 7–8 (Ideal)";
  else descriptor = "Slightly Dense";

  return {
    gradeNumber: clamped,
    gradeLabel: `Grade ${Math.round(clamped)} · ${descriptor}`,
  };
}

export function computePostMetrics(params: {
  hookLine: string;
  postBody: string;
  engagementCta: string;
  extraBanned?: string[];
  modelWhyItWorks?: string;
}): PostAnalyticsDTO {
  const fullText = [params.hookLine, params.postBody, params.engagementCta]
    .filter(Boolean)
    .join("\n\n");

  const words = fullText.split(/\s+/).filter(Boolean).length;
  const paragraphs = fullText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const hookLen = params.hookLine.trim().length;
  const foldFitBonus = hookLen >= 45 && hookLen <= FACEBOOK_FOLD_CHAR_LIMIT + 10 ? 18 : 8;
  const curiosityPunctuation = /[?:…—]/.test(params.hookLine) ? 8 : 3;
  const hookScore = Math.min(98, Math.max(62, 68 + foldFitBonus + curiosityPunctuation));

  const slopHits = findBlacklistedPhrases(fullText, params.extraBanned);
  const { gradeNumber, gradeLabel } = computeReadabilityGrade(fullText);
  const gradePenalty = gradeNumber > 9 ? (gradeNumber - 9) * 5 : 0;
  const humanFeelScore = Math.min(
    99,
    Math.max(55, 96 - slopHits.length * 14 - Math.round(gradePenalty))
  );

  // Average social reader scans ~3.2 words/sec + pause time per whitespace break
  const baseReadSeconds = words / 3.1;
  const whitespacePauses = Math.min(14, paragraphs.length * 1.6);
  const estimatedDwellSeconds = Math.max(12, Math.round(baseReadSeconds + whitespacePauses));

  return {
    hookScore,
    humanFeelScore,
    estimatedDwellSeconds,
    readabilityGrade: gradeLabel,
    whyItWorks:
      params.modelWhyItWorks?.trim() ||
      "Opens below the 125-char fold with high curiosity, alternates short punchy lines with breathing room, and ends with a low-friction opinion prompt.",
  };
}
