export interface PlatformFormattablePost {
  hookLine: string;
  postBody: string;
  engagementCta?: string;
  hashtags?: string[];
  keywordsUsed?: string[];
  language?: string;
  videoUrl?: string;
  youtubeTitle?: string;
  youtubeDescription?: string;
  youtubeTags?: string[];
  instagramHashtags?: string[];
}

export function normalizeHashtag(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{N}_]/gu, "");
  return cleaned ? `#${cleaned}` : "";
}

function dedupeHashtags(items: string[], limit: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const tag = normalizeHashtag(raw);
    if (!tag || tag.length < 2) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= limit) break;
  }
  return out;
}

function keywordsToTags(keywords?: string[]): string[] {
  if (!Array.isArray(keywords)) return [];
  return keywords
    .map((kw) =>
      kw
        .trim()
        .split(/\s+/)
        .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
        .filter(Boolean)
        .map((w, idx) =>
          idx === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
        )
        .join("")
    )
    .filter((t) => t.length >= 2);
}

export function buildFacebookFormat(post: PlatformFormattablePost): {
  text: string;
  hashtags: string[];
  foldCharLimit: number;
} {
  const hashtags = dedupeHashtags(post.hashtags || [], 5);
  const text = [
    post.hookLine,
    post.postBody,
    post.engagementCta,
    hashtags.join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    text,
    hashtags,
    foldCharLimit: 125,
  };
}

export function buildInstagramFormat(post: PlatformFormattablePost): {
  captionBody: string;
  hashtags: string[];
  fullCaption: string;
  charCount: number;
  maxChars: number;
  maxHashtags: number;
} {
  const baseTags = [
    ...(post.instagramHashtags || []),
    ...(post.hashtags || []),
    ...keywordsToTags(post.keywordsUsed),
    ...(post.videoUrl ? ["#reels", "#reelsinstagram", "#trendingreels"] : []),
    ...(post.language === "Hindi"
      ? ["#hindimotivation", "#hindireels", "#hindithoughts"]
      : post.language === "Hinglish"
        ? ["#hinglish", "#indiancreators", "#desicreators"]
        : ["#contentcreator", "#growthmindset", "#viralposts"]),
  ];

  const hashtags = dedupeHashtags(baseTags, 15);
  const captionBody = [post.hookLine, post.postBody, post.engagementCta]
    .filter(Boolean)
    .join("\n\n");

  const hashLine = hashtags.join(" ");
  let fullCaption = hashLine ? `${captionBody}\n\n.\n.\n${hashLine}` : captionBody;
  if (fullCaption.length > 2200) {
    const reserve = hashLine.length + 10;
    const trimmedBody = captionBody.slice(0, Math.max(120, 2200 - reserve)).trimEnd();
    fullCaption = hashLine ? `${trimmedBody}\n\n${hashLine}` : trimmedBody;
  }

  return {
    captionBody,
    hashtags,
    fullCaption: fullCaption.slice(0, 2200),
    charCount: Math.min(2200, fullCaption.length),
    maxChars: 2200,
    maxHashtags: 30,
  };
}

function clampYouTubeTitle(rawTitle: string): string {
  const clean = rawTitle.replace(/\s+/g, " ").trim();
  const hasShorts = /#shorts\b/i.test(clean);
  if (hasShorts) {
    return clean.slice(0, 100).trim();
  }
  const suffix = " #Shorts";
  if (clean.length + suffix.length <= 100) {
    return `${clean}${suffix}`;
  }
  return `${clean.slice(0, 100 - suffix.length - 1).trimEnd()}…${suffix}`;
}

export function buildYouTubeFormat(post: PlatformFormattablePost): {
  title: string;
  description: string;
  tags: string[];
  hashtags: string[];
  titleCharCount: number;
  maxTitleChars: number;
  descriptionCharCount: number;
  maxDescriptionChars: number;
  tagsCharCount: number;
  maxTagsChars: number;
} {
  const titleSource = post.youtubeTitle?.trim() || post.hookLine || "PostLok Short";
  const title = clampYouTubeTitle(titleSource);

  const hashtags = dedupeHashtags(
    [
      "#Shorts",
      ...(post.hashtags || []),
      ...(post.instagramHashtags || []),
      ...keywordsToTags(post.keywordsUsed),
    ],
    8
  );

  const rawDesc =
    post.youtubeDescription?.trim() ||
    [post.hookLine, post.postBody, post.engagementCta].filter(Boolean).join("\n\n");

  const hasShortsInDesc = /#shorts\b/i.test(rawDesc);
  const tagLine = hashtags.join(" ");
  const description = (
    hasShortsInDesc
      ? rawDesc
      : `${rawDesc}\n\n${tagLine}`
  )
    .trim()
    .slice(0, 5000);

  const rawTagPool = [
    "Shorts",
    ...(post.youtubeTags || []),
    ...(post.keywordsUsed || []),
    ...(post.hashtags || []).map((h) => h.replace(/^#+/, "")),
  ];

  const tags: string[] = [];
  const seenTags = new Set<string>();
  let totalTagChars = 0;

  for (const item of rawTagPool) {
    const cleanTag = item.replace(/[#<>"]/g, "").replace(/\s+/g, " ").trim();
    if (!cleanTag || cleanTag.length < 2 || cleanTag.length > 40) continue;
    const key = cleanTag.toLowerCase();
    if (seenTags.has(key)) continue;
    // YouTube enforces <= 500 characters across all tags combined
    const addedLen = cleanTag.length + (tags.length > 0 ? 1 : 0);
    if (totalTagChars + addedLen > 480) break;
    seenTags.add(key);
    tags.push(cleanTag);
    totalTagChars += addedLen;
    if (tags.length >= 15) break;
  }

  return {
    title,
    description,
    tags,
    hashtags,
    titleCharCount: title.length,
    maxTitleChars: 100,
    descriptionCharCount: description.length,
    maxDescriptionChars: 5000,
    tagsCharCount: tags.join(",").length,
    maxTagsChars: 500,
  };
}
