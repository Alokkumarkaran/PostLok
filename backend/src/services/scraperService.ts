import crypto from "node:crypto";
import { Type } from "@google/genai";
import { AI_MODELS, type WatchlistPlatform } from "../shared/constants";
import { generateStructuredJson, isGeminiConfigured } from "../ai/genai";

export type ScrapedPostProvider =
  | "scrapecreators"
  | "apify"
  | "facebook-graph"
  | "youtube-rss"
  | "youtube-video"
  | "bluesky-public"
  | "reddit-json"
  | "rss-feed"
  | "x-syndication"
  | "x-fxtwitter"
  | "x-oembed"
  | "free-web-reader"
  | "demo-feed"
  | "manual-paste";

export interface ScrapedPostItem {
  externalPostId: string;
  originalUrl: string;
  originalText: string;
  publishedAt: Date;
  metrics: {
    likes: number;
    comments: number;
    shares: number;
    views: number;
  };
  provider: ScrapedPostProvider;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : "";
}

export function buildDemoFeedForSource(params: {
  sourceName: string;
  platform: WatchlistPlatform;
  handle: string;
  category: string;
}): ScrapedPostItem[] {
  const cleanHandle = params.handle.replace(/^@/, "") || "creator";
  const topic = params.category || "Creator Economy & Growth";
  const now = Date.now();

  return [
    {
      externalPostId: `demo-${params.platform}-${cleanHandle}-1`,
      originalUrl: `https://example.com/${params.platform}/${cleanHandle}/post-1`,
      originalText: `Most people think posting 3 times a day grows a page. Last quarter we tested cutting from 21 posts/week down to 4 deeply researched stories about ${topic}. Reach per post jumped 3.4x because readers actually stayed past the first two lines instead of scrolling away.`,
      publishedAt: new Date(now - 1000 * 60 * 60 * 5),
      metrics: { likes: 1840, comments: 214, shares: 312, views: 48200 },
      provider: "demo-feed",
    },
    {
      externalPostId: `demo-${params.platform}-${cleanHandle}-3`,
      originalUrl: `https://example.com/${params.platform}/${cleanHandle}/post-3`,
      originalText: `Watched a small neighborhood founder turn down a ₹15L agency retainer and instead spend 20 minutes every morning answering 5 real customer DMs in public posts. Six months later their organic inbound pipeline beat paid ads 2-to-1. Attention follows specificity, not polish.`,
      publishedAt: new Date(now - 1000 * 60 * 60 * 19),
      metrics: { likes: 2490, comments: 318, shares: 470, views: 69500 },
      provider: "demo-feed",
    },
  ];
}

/**
 * 100% FREE: Official YouTube RSS/Atom feed fetcher (zero API key needed).
 */
async function fetchFreeYouTubeRss(
  profileUrl: string,
  handle: string
): Promise<ScrapedPostItem[]> {
  let channelId = "";
  let rssUrl = "";
  const channelMatch = profileUrl.match(/\/channel\/(UC[a-zA-Z0-9_-]+)/);
  if (channelMatch) {
    channelId = channelMatch[1];
  } else if (profileUrl.includes("/user/")) {
    const userMatch = profileUrl.match(/\/user\/([^/?#]+)/);
    if (userMatch) {
      rssUrl = `https://www.youtube.com/feeds/videos.xml?user=${encodeURIComponent(
        userMatch[1]
      )}`;
    }
  } else {
    const targetUrl = profileUrl.startsWith("http")
      ? profileUrl
      : `https://www.youtube.com/@${handle.replace(/^@/, "")}`;
    const pageRes = await fetch(targetUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      const idMatch =
        html.match(/"channelId":"(UC[a-zA-Z0-9_-]+)"/) ||
        html.match(/channel_id=(UC[a-zA-Z0-9_-]+)/) ||
        html.match(/<meta itemprop="identifier" content="(UC[a-zA-Z0-9_-]+)"/);
      if (idMatch) channelId = idMatch[1];
    }
  }

  if (!rssUrl) {
    if (!channelId) {
      throw new Error("Could not resolve YouTube channelId for RSS feed.");
    }
    rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(
      channelId
    )}`;
  }

  const rssRes = await fetch(rssUrl, { signal: AbortSignal.timeout(12000) });
  if (!rssRes.ok) {
    throw new Error(`YouTube RSS HTTP ${rssRes.status}`);
  }

  const xml = await rssRes.text();
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  const items: ScrapedPostItem[] = [];

  for (const entry of entries.slice(0, 8)) {
    const videoId = extractTag(entry, "yt:videoId");
    const title = extractTag(entry, "title");
    const desc = extractTag(entry, "media:description");
    const published = extractTag(entry, "published");
    const viewsMatch = entry.match(/views="(\d+)"/);
    const likesMatch = entry.match(/count="(\d+)"/);
    const linkMatch = entry.match(/<link[^>]+href="([^"]+)"/);

    const combinedText = [title, desc ? desc.slice(0, 650) : ""]
      .filter(Boolean)
      .join("\n\n");
    if (!combinedText) continue;

    items.push({
      externalPostId: videoId || crypto.createHash("md5").update(combinedText).digest("hex"),
      originalUrl: linkMatch?.[1] || `https://www.youtube.com/watch?v=${videoId}`,
      originalText: combinedText,
      publishedAt: published ? new Date(published) : new Date(),
      metrics: {
        likes: Number(likesMatch?.[1] || 0),
        comments: 0,
        shares: 0,
        views: Number(viewsMatch?.[1] || 0),
      },
      provider: "youtube-rss",
    });
  }

  return items;
}

/**
 * 100% FREE: Official Bluesky Public AppView API (zero API key needed).
 */
async function fetchFreeBlueskyFeed(
  profileUrl: string,
  handle: string
): Promise<ScrapedPostItem[]> {
  const urlMatch = profileUrl.match(/bsky\.app\/profile\/([^/?#]+)/i);
  let actor = (urlMatch?.[1] || handle).replace(/^@/, "").trim();
  if (!actor.includes(".")) {
    actor = `${actor}.bsky.social`;
  }

  const endpoint = `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(
    actor
  )}&limit=12&filter=posts_no_replies`;

  const res = await fetch(endpoint, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    throw new Error(`Bluesky Public API HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    feed?: Array<{
      post?: {
        uri?: string;
        cid?: string;
        record?: { text?: string; createdAt?: string };
        likeCount?: number;
        replyCount?: number;
        repostCount?: number;
      };
    }>;
  };

  const items: ScrapedPostItem[] = [];
  for (const entry of json.feed || []) {
    const p = entry.post;
    const text = p?.record?.text?.trim();
    if (!text) continue;
    const rkey = p?.uri?.split("/").pop() || p?.cid || `${items.length}`;

    items.push({
      externalPostId: p?.cid || rkey,
      originalUrl: `https://bsky.app/profile/${actor}/post/${rkey}`,
      originalText: text,
      publishedAt: p?.record?.createdAt ? new Date(p.record.createdAt) : new Date(),
      metrics: {
        likes: Number(p?.likeCount || 0),
        comments: Number(p?.replyCount || 0),
        shares: Number(p?.repostCount || 0),
        views: 0,
      },
      provider: "bluesky-public",
    });
  }

  return items;
}

/**
 * 100% FREE: Reddit Public JSON feed (subreddits or user profiles, zero API key needed).
 */
async function fetchFreeRedditJson(profileUrl: string): Promise<ScrapedPostItem[]> {
  const cleanUrl = profileUrl.split("?")[0].replace(/\/$/, "");
  const jsonUrl = cleanUrl.endsWith(".json")
    ? cleanUrl
    : `${cleanUrl}/hot.json?limit=10`;

  const res = await fetch(jsonUrl, {
    headers: { "User-Agent": "PostLok/1.0 (Content Research)" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Reddit JSON HTTP ${res.status}`);
  }

  const payload = (await res.json()) as {
    data?: {
      children?: Array<{
        data?: {
          id?: string;
          title?: string;
          selftext?: string;
          permalink?: string;
          created_utc?: number;
          ups?: number;
          num_comments?: number;
          stickied?: boolean;
        };
      }>;
    };
  };

  const items: ScrapedPostItem[] = [];
  for (const child of payload.data?.children || []) {
    const d = child.data;
    if (!d || d.stickied) continue;
    const text = [d.title, d.selftext ? d.selftext.slice(0, 700) : ""]
      .filter(Boolean)
      .join("\n\n")
      .trim();
    if (!text) continue;

    items.push({
      externalPostId: d.id || `${items.length}`,
      originalUrl: d.permalink
        ? `https://www.reddit.com${d.permalink}`
        : profileUrl,
      originalText: text,
      publishedAt: d.created_utc ? new Date(d.created_utc * 1000) : new Date(),
      metrics: {
        likes: Number(d.ups || 0),
        comments: Number(d.num_comments || 0),
        shares: 0,
        views: 0,
      },
      provider: "reddit-json",
    });
  }

  return items;
}

/**
 * 100% FREE: Generic RSS / Atom / Substack / Medium feed fetcher.
 */
async function fetchFreeRssFeed(profileUrl: string): Promise<ScrapedPostItem[]> {
  let feedUrl = profileUrl.trim();
  if (feedUrl.includes("substack.com") && !feedUrl.endsWith("/feed")) {
    feedUrl = `${feedUrl.replace(/\/$/, "")}/feed`;
  }

  const res = await fetch(feedUrl, {
    headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`RSS feed HTTP ${res.status}`);
  }

  const xml = await res.text();
  const blocks =
    xml.match(/<item>[\s\S]*?<\/item>/g) ||
    xml.match(/<entry>[\s\S]*?<\/entry>/g) ||
    [];

  const items: ScrapedPostItem[] = [];
  for (const block of blocks.slice(0, 10)) {
    const title = extractTag(block, "title");
    const desc =
      extractTag(block, "description") ||
      extractTag(block, "content") ||
      extractTag(block, "summary");
    const guid = extractTag(block, "guid") || extractTag(block, "id");
    const pubDate = extractTag(block, "pubDate") || extractTag(block, "published");
    const linkMatch =
      block.match(/<link>([\s\S]*?)<\/link>/i) ||
      block.match(/<link[^>]+href="([^"]+)"/i);
    const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : feedUrl;

    const text = [title, desc ? desc.slice(0, 700) : ""]
      .filter(Boolean)
      .join("\n\n")
      .trim();
    if (!text) continue;

    items.push({
      externalPostId:
        guid || crypto.createHash("md5").update(text).digest("hex").slice(0, 16),
      originalUrl: link,
      originalText: text,
      publishedAt: pubDate ? new Date(pubDate) : new Date(),
      metrics: { likes: 0, comments: 0, shares: 0, views: 0 },
      provider: "rss-feed",
    });
  }

  return items;
}

/**
 * 100% FREE: X/Twitter public syndication timeline embed.
 */
async function fetchFreeXSydication(handle: string): Promise<ScrapedPostItem[]> {
  const cleanHandle = handle.replace(/^@/, "").trim();
  if (!cleanHandle) return [];

  const url = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(
    cleanHandle
  )}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return [];

  const html = await res.text();
  const nextDataMatch = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!nextDataMatch) return [];

  const parsed = JSON.parse(nextDataMatch[1]) as {
    props?: {
      pageProps?: {
        timeline?: {
          entries?: Array<{
            content?: {
              tweet?: {
                id_str?: string;
                full_text?: string;
                text?: string;
                created_at?: string;
                favorite_count?: number;
                reply_count?: number;
                retweet_count?: number;
              };
            };
          }>;
        };
      };
    };
  };

  const entries = parsed.props?.pageProps?.timeline?.entries || [];
  const items: ScrapedPostItem[] = [];
  for (const entry of entries.slice(0, 10)) {
    const t = entry.content?.tweet;
    const text = (t?.full_text || t?.text || "").trim();
    if (!text) continue;
    items.push({
      externalPostId: t?.id_str || `${items.length}`,
      originalUrl: `https://x.com/${cleanHandle}/status/${t?.id_str || ""}`,
      originalText: text,
      publishedAt: t?.created_at ? new Date(t.created_at) : new Date(),
      metrics: {
        likes: Number(t?.favorite_count || 0),
        comments: Number(t?.reply_count || 0),
        shares: Number(t?.retweet_count || 0),
        views: 0,
      },
      provider: "x-syndication",
    });
  }
  return items;
}

/**
 * Try Meta Graph API v26.0 directly when a Page Access Token is present
 * (works for pages the user's token can read).
 */
async function fetchFacebookGraphPosts(
  profileUrl: string,
  handle: string
): Promise<ScrapedPostItem[]> {
  const token = process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();
  if (!token) return [];

  const cleanTarget = handle.replace(/^@/, "").trim() || profileUrl;
  const endpoint = `https://graph.facebook.com/v26.0/${encodeURIComponent(
    cleanTarget
  )}/posts?fields=id,message,created_time,permalink_url,shares,likes.summary(true),comments.summary(true)&limit=8&access_token=${encodeURIComponent(
    token
  )}`;

  const res = await fetch(endpoint, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) return [];

  const json = (await res.json()) as {
    data?: Array<{
      id?: string;
      message?: string;
      created_time?: string;
      permalink_url?: string;
      shares?: { count?: number };
      likes?: { summary?: { total_count?: number } };
      comments?: { summary?: { total_count?: number } };
    }>;
    error?: { message?: string };
  };

  if (json.error || !Array.isArray(json.data)) return [];

  const items: ScrapedPostItem[] = [];
  for (const post of json.data) {
    const text = post.message?.trim();
    if (!text) continue;
    items.push({
      externalPostId: post.id || `${items.length}`,
      originalUrl: post.permalink_url || profileUrl,
      originalText: text,
      publishedAt: post.created_time ? new Date(post.created_time) : new Date(),
      metrics: {
        likes: Number(post.likes?.summary?.total_count || 0),
        comments: Number(post.comments?.summary?.total_count || 0),
        shares: Number(post.shares?.count || 0),
        views: 0,
      },
      provider: "facebook-graph",
    });
  }
  return items;
}

/**
 * Strips markdown image tags, verbose URLs, and repeated whitespace so Gemini receives dense readable copy.
 */
function compactWebMarkdown(raw: string, maxChars: number): string {
  return raw
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars);
}

/**
 * 100% FREE: Public Web Reader (r.jina.ai) + Gemini extraction for public social profiles/pages.
 */
async function fetchFreeWebReaderPosts(params: {
  profileUrl: string;
  platform: WatchlistPlatform;
}): Promise<ScrapedPostItem[]> {
  if (!isGeminiConfigured()) {
    return [];
  }

  const readerUrl = `https://r.jina.ai/${params.profileUrl}`;
  const res = await fetch(readerUrl, {
    headers: { Accept: "text/plain" },
    signal: AbortSignal.timeout(18000),
  });

  if (!res.ok) {
    throw new Error(`Web reader HTTP ${res.status}`);
  }

  const rawMarkdown = await res.text();
  const lower = rawMarkdown.toLowerCase();
  const looksLikeLoginWall =
    lower.includes("log into facebook") ||
    lower.includes("log in or sign up") ||
    lower.includes("you must log in to continue") ||
    (lower.includes("log in") && lower.includes("create new account"));

  if (rawMarkdown.length < 250 || looksLikeLoginWall) {
    throw new Error(
      `${params.platform} requires login to view this profile/page publicly.`
    );
  }
  const markdown = compactWebMarkdown(rawMarkdown, 3200);

  const extractionSchema = {
    type: Type.OBJECT,
    properties: {
      posts: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            text: { type: Type.STRING },
            url: { type: Type.STRING },
            likes: { type: Type.NUMBER },
            comments: { type: Type.NUMBER },
            shares: { type: Type.NUMBER },
          },
          required: ["text"],
        },
      },
    },
    required: ["posts"],
  };

  const { data } = await generateStructuredJson<{
    posts: Array<{
      text: string;
      url?: string;
      likes?: number;
      comments?: number;
      shares?: number;
    }>;
  }>({
    model: AI_MODELS.triage,
    fallbackModel: AI_MODELS.writerFallback,
    systemInstruction:
      "Extract real social posts/articles from public markdown. Ignore nav/login/cookies. Return empty array if none.",
    prompt: `${params.platform} | ${params.profileUrl}\n${markdown}`,
    responseSchema: extractionSchema,
    temperature: 0.1,
    maxOutputTokens: 750,
    thinkingBudget: 0,
  });

  const normalized: ScrapedPostItem[] = [];
  for (const p of (data.posts || []).slice(0, 8)) {
    const cleanText = p.text?.trim();
    if (!cleanText || cleanText.length < 30) continue;
    normalized.push({
      externalPostId: crypto
        .createHash("sha256")
        .update(`${params.profileUrl}:${cleanText.slice(0, 140)}`)
        .digest("hex")
        .slice(0, 20),
      originalUrl: p.url?.trim() || params.profileUrl,
      originalText: cleanText,
      publishedAt: new Date(),
      metrics: {
        likes: Number(p.likes || 0),
        comments: Number(p.comments || 0),
        shares: Number(p.shares || 0),
        views: 0,
      },
      provider: "free-web-reader",
    });
  }

  return normalized;
}

async function fetchFromScrapeCreators(params: {
  platform: WatchlistPlatform;
  profileUrl: string;
  handle: string;
  apiKey: string;
}): Promise<ScrapedPostItem[]> {
  const endpointMap: Partial<Record<WatchlistPlatform, string>> = {
    facebook: "https://api.scrapecreators.com/v1/facebook/profile/posts",
    instagram: "https://api.scrapecreators.com/v1/instagram/user/posts",
    x: "https://api.scrapecreators.com/v1/twitter/user-tweets",
    linkedin: "https://api.scrapecreators.com/v1/linkedin/profile",
    youtube: "https://api.scrapecreators.com/v1/youtube/channel/videos",
  };

  const base = endpointMap[params.platform];
  if (!base) return [];

  const url = new URL(base);
  if (params.platform === "facebook" || params.platform === "linkedin") {
    url.searchParams.set("url", params.profileUrl);
  } else {
    url.searchParams.set("handle", params.handle.replace(/^@/, ""));
  }

  const res = await fetch(url.toString(), {
    headers: {
      "x-api-key": params.apiKey,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`ScrapeCreators HTTP ${res.status}`);
  }

  const payload = (await res.json()) as Record<string, unknown>;
  const rawItems =
    (Array.isArray(payload.posts) && payload.posts) ||
    (Array.isArray(payload.data) && payload.data) ||
    (Array.isArray(payload.items) && payload.items) ||
    (Array.isArray(payload.tweets) && payload.tweets) ||
    (Array.isArray(payload.videos) && payload.videos) ||
    [];

  const normalized: ScrapedPostItem[] = [];
  for (const entry of rawItems.slice(0, 10)) {
    const item = entry as Record<string, unknown>;
    const text = String(
      item.text ?? item.caption ?? item.message ?? item.description ?? item.title ?? ""
    ).trim();
    if (!text) continue;

    const id = String(
      item.id ?? item.post_id ?? item.shortcode ?? item.url ?? `${Date.now()}-${normalized.length}`
    );
    normalized.push({
      externalPostId: id,
      originalUrl: String(item.url ?? item.permalink ?? params.profileUrl),
      originalText: text,
      publishedAt: item.created_at ? new Date(String(item.created_at)) : new Date(),
      metrics: {
        likes: Number(item.likes ?? item.like_count ?? item.favorite_count ?? 0),
        comments: Number(item.comments ?? item.comment_count ?? item.reply_count ?? 0),
        shares: Number(item.shares ?? item.share_count ?? item.retweet_count ?? 0),
        views: Number(item.views ?? item.view_count ?? 0),
      },
      provider: "scrapecreators",
    });
  }

  return normalized;
}

async function fetchFromApify(params: {
  platform: WatchlistPlatform;
  profileUrl: string;
  token: string;
}): Promise<ScrapedPostItem[]> {
  const actorMap: Partial<Record<WatchlistPlatform, string>> = {
    facebook: "apify~facebook-posts-scraper",
    instagram: "apify~instagram-post-scraper",
    x: "apidojo~tweet-scraper",
    linkedin: "curious_coder~linkedin-post-search-scraper",
    youtube: "streamers~youtube-scraper",
  };

  const actor = actorMap[params.platform];
  if (!actor) return [];

  const endpoint = `https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?token=${encodeURIComponent(
    params.token
  )}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      startUrls: [{ url: params.profileUrl }],
      resultsLimit: 8,
      maxItems: 8,
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    throw new Error(`Apify HTTP ${res.status}`);
  }

  const items = (await res.json()) as Array<Record<string, unknown>>;
  const normalized: ScrapedPostItem[] = [];
  for (const item of items.slice(0, 10)) {
    const text = String(
      item.text ?? item.caption ?? item.full_text ?? item.title ?? ""
    ).trim();
    if (!text) continue;

    const id = String(
      item.postId ?? item.id ?? item.url ?? `${Date.now()}-${normalized.length}`
    );
    normalized.push({
      externalPostId: id,
      originalUrl: String(item.url ?? item.postUrl ?? params.profileUrl),
      originalText: text,
      publishedAt: item.time ? new Date(String(item.time)) : new Date(),
      metrics: {
        likes: Number(item.likes ?? item.likesCount ?? 0),
        comments: Number(item.comments ?? item.commentsCount ?? 0),
        shares: Number(item.shares ?? item.sharesCount ?? 0),
        views: Number(item.views ?? item.viewCount ?? 0),
      },
      provider: "apify",
    });
  }

  return normalized;
}

export async function fetchPostsForSource(params: {
  sourceName: string;
  platform: WatchlistPlatform;
  profileUrl: string;
  handle: string;
  category: string;
  allowDemoFallback?: boolean;
}): Promise<{
  posts: ScrapedPostItem[];
  providerUsed: ScrapedPostItem["provider"];
  note?: string;
}> {
  const scrapeCreatorsKey = process.env.SCRAPECREATORS_API_KEY?.trim();
  const apifyToken = process.env.APIFY_API_TOKEN?.trim();

  if (scrapeCreatorsKey) {
    try {
      const posts = await fetchFromScrapeCreators({
        platform: params.platform,
        profileUrl: params.profileUrl,
        handle: params.handle,
        apiKey: scrapeCreatorsKey,
      });
      if (posts.length > 0) {
        return { posts, providerUsed: "scrapecreators" };
      }
    } catch {
      // fall through to free fetchers
    }
  }

  if (apifyToken) {
    try {
      const posts = await fetchFromApify({
        platform: params.platform,
        profileUrl: params.profileUrl,
        token: apifyToken,
      });
      if (posts.length > 0) {
        return { posts, providerUsed: "apify" };
      }
    } catch {
      // fall through to free fetchers
    }
  }

  // 100% FREE Native Live Fetchers (never silently returns fake demo posts!)
  if (params.platform === "youtube" || params.profileUrl.includes("youtube.com")) {
    const posts = await fetchFreeYouTubeRss(params.profileUrl, params.handle);
    if (posts.length > 0) {
      return {
        posts,
        providerUsed: "youtube-rss",
        note: "Fetched actual videos via free YouTube RSS feed.",
      };
    }
  }

  if (params.platform === "bluesky" || params.profileUrl.includes("bsky.app")) {
    const posts = await fetchFreeBlueskyFeed(params.profileUrl, params.handle);
    if (posts.length > 0) {
      return {
        posts,
        providerUsed: "bluesky-public",
        note: "Fetched actual posts & engagement via free Bluesky Public API.",
      };
    }
  }

  if (params.platform === "reddit" || params.profileUrl.includes("reddit.com")) {
    const posts = await fetchFreeRedditJson(params.profileUrl);
    if (posts.length > 0) {
      return {
        posts,
        providerUsed: "reddit-json",
        note: "Fetched actual top posts & scores via free Reddit JSON.",
      };
    }
  }

  if (
    params.platform === "rss" ||
    params.profileUrl.includes("substack.com") ||
    params.profileUrl.endsWith(".xml") ||
    params.profileUrl.includes("/feed")
  ) {
    const posts = await fetchFreeRssFeed(params.profileUrl);
    if (posts.length > 0) {
      return {
        posts,
        providerUsed: "rss-feed",
        note: "Fetched actual entries via free RSS/Atom feed.",
      };
    }
  }

  if (params.platform === "x") {
    const xPosts = await fetchFreeXSydication(params.handle).catch(() => []);
    if (xPosts.length > 0) {
      return {
        posts: xPosts,
        providerUsed: "x-syndication",
        note: "Fetched actual tweets via free X syndication timeline.",
      };
    }
  }

  if (params.platform === "facebook") {
    const fbGraphPosts = await fetchFacebookGraphPosts(
      params.profileUrl,
      params.handle
    ).catch(() => []);
    if (fbGraphPosts.length > 0) {
      return {
        posts: fbGraphPosts,
        providerUsed: "facebook-graph",
        note: "Fetched actual posts via Meta Graph API v26.0.",
      };
    }
  }

  try {
    const webPosts = await fetchFreeWebReaderPosts({
      profileUrl: params.profileUrl,
      platform: params.platform,
    });
    if (webPosts.length > 0) {
      return {
        posts: webPosts,
        providerUsed: "free-web-reader",
        note: "Extracted actual public posts via free Web Reader.",
      };
    }
  } catch (webErr) {
    if (params.allowDemoFallback) {
      return {
        posts: buildDemoFeedForSource(params),
        providerUsed: "demo-feed",
        note: "Used explicit demo mode.",
      };
    }
    const reason = webErr instanceof Error ? webErr.message : "Blocked by login wall";
    throw new Error(
      `Could not fetch real posts from ${params.platform} (@${params.handle}): ${reason} Use YouTube, Bluesky, Reddit, or RSS/Substack for 100% free live fetching, or use "Test with Pasted Post".`
    );
  }

  if (params.allowDemoFallback) {
    return {
      posts: buildDemoFeedForSource(params),
      providerUsed: "demo-feed",
      note: "Used explicit demo mode.",
    };
  }

  throw new Error(
    `No public posts found for ${params.platform} (@${params.handle}) without login. Try a YouTube channel, Bluesky profile, Reddit community, or Substack/RSS feed for 100% free live fetching, or paste a post via "Test with Pasted Post".`
  );
}

export interface ExtractedSinglePost {
  platform: WatchlistPlatform;
  url: string;
  authorName?: string;
  title?: string;
  text: string;
  provider: string;
  metrics: {
    likes: number;
    comments: number;
    shares: number;
    views: number;
  };
}

export function detectPlatformFromPostUrl(url: string): WatchlistPlatform {
  const lower = url.toLowerCase();
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) return "youtube";
  if (lower.includes("twitter.com") || lower.includes("x.com")) return "x";
  if (lower.includes("reddit.com") || lower.includes("redd.it")) return "reddit";
  if (lower.includes("bsky.app")) return "bluesky";
  if (lower.includes("instagram.com")) return "instagram";
  if (lower.includes("facebook.com") || lower.includes("fb.watch")) return "facebook";
  if (lower.includes("linkedin.com")) return "linkedin";
  return "rss";
}

function extractYouTubeVideoId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.replace(/^\/+/, "").split("/")[0];
      return id || null;
    }
    const v = u.searchParams.get("v");
    if (v) return v;
    const pathMatch = u.pathname.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{6,})/);
    if (pathMatch) return pathMatch[1];
  } catch {
    // ignore
  }
  return null;
}

async function extractFreeYouTubeVideoPost(url: string): Promise<ExtractedSinglePost> {
  const videoId = extractYouTubeVideoId(url);
  if (!videoId) {
    throw new Error("Could not detect YouTube video ID from that link.");
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  let title = "";
  let authorName = "";
  let description = "";
  let transcript = "";
  let views = 0;

  // 1) Official free YouTube oEmbed
  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (oembedRes.ok) {
      const oe = (await oembedRes.json()) as {
        title?: string;
        author_name?: string;
      };
      title = oe.title?.trim() || "";
      authorName = oe.author_name?.trim() || "";
    }
  } catch {
    // fallback to watch page HTML below
  }

  // 2) Watch page metadata + free caption track extraction
  try {
    const pageRes = await fetch(canonicalUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9,hi;q=0.8",
      },
      signal: AbortSignal.timeout(12000),
    });

    if (pageRes.ok) {
      const html = await pageRes.text();
      const playerMatch = html.match(
        /ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\})\s*;/
      );
      if (playerMatch) {
        try {
          const player = JSON.parse(playerMatch[1]) as {
            videoDetails?: {
              title?: string;
              author?: string;
              shortDescription?: string;
              viewCount?: string;
            };
            captions?: {
              playerCaptionsTracklistRenderer?: {
                captionTracks?: Array<{
                  baseUrl?: string;
                  languageCode?: string;
                }>;
              };
            };
          };
          if (!title && player.videoDetails?.title) {
            title = player.videoDetails.title.trim();
          }
          if (!authorName && player.videoDetails?.author) {
            authorName = player.videoDetails.author.trim();
          }
          if (player.videoDetails?.shortDescription) {
            description = player.videoDetails.shortDescription.trim();
          }
          if (player.videoDetails?.viewCount) {
            views = Number(player.videoDetails.viewCount) || 0;
          }

          const tracks =
            player.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
          const preferredTrack =
            tracks.find((t) => t.languageCode?.startsWith("en")) ||
            tracks.find((t) => t.languageCode?.startsWith("hi")) ||
            tracks[0];
          if (preferredTrack?.baseUrl) {
            const capRes = await fetch(preferredTrack.baseUrl, {
              signal: AbortSignal.timeout(10000),
            });
            if (capRes.ok) {
              const capXml = await capRes.text();
              const lines = [...capXml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
                .map((m) => decodeXmlEntities(m[1]))
                .filter(Boolean);
              if (lines.length > 0) {
                transcript = lines.join(" ").replace(/\s+/g, " ").trim().slice(0, 2200);
              }
            }
          }
        } catch {
          // ignore malformed player JSON
        }
      }
    }
  } catch {
    // ignore HTML fetch errors if oEmbed succeeded
  }

  const combined = [
    title ? `Title: ${title}` : "",
    authorName ? `Creator: ${authorName}` : "",
    transcript ? `Spoken Transcript:\n${transcript}` : "",
    description ? `Description:\n${description.slice(0, 1200)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  if (!combined) {
    throw new Error("Could not extract content from this YouTube video URL.");
  }

  return {
    platform: "youtube",
    url: canonicalUrl,
    authorName,
    title,
    text: combined,
    provider: "youtube-video",
    metrics: { likes: 0, comments: 0, shares: 0, views },
  };
}

async function extractFreeXPost(url: string): Promise<ExtractedSinglePost> {
  const match = url.match(/(?:x\.com|twitter\.com)\/([^/?#]+)\/status\/(\d+)/i);
  const handle = match?.[1] || "i";
  const statusId = match?.[2] || "";

  // 1) Free FxTwitter public JSON endpoint (rich text + engagement metrics)
  if (statusId) {
    try {
      const fxRes = await fetch(
        `https://api.fxtwitter.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(statusId)}`,
        {
          headers: { "User-Agent": "PostLok/1.0" },
          signal: AbortSignal.timeout(10000),
        }
      );
      if (fxRes.ok) {
        const fx = (await fxRes.json()) as {
          tweet?: {
            text?: string;
            author?: { name?: string; screen_name?: string };
            likes?: number;
            retweets?: number;
            replies?: number;
            views?: number;
            quote?: { text?: string; author?: { screen_name?: string } };
          };
        };
        const t = fx.tweet;
        if (t?.text?.trim()) {
          const quotePart = t.quote?.text
            ? `\n\nQuoted (@${t.quote.author?.screen_name || "post"}): ${t.quote.text}`
            : "";
          return {
            platform: "x",
            url,
            authorName: t.author?.name || `@${t.author?.screen_name || handle}`,
            text: `${t.text.trim()}${quotePart}`,
            provider: "x-fxtwitter",
            metrics: {
              likes: Number(t.likes || 0),
              comments: Number(t.replies || 0),
              shares: Number(t.retweets || 0),
              views: Number(t.views || 0),
            },
          };
        }
      }
    } catch {
      // fallback to syndication / oembed
    }

    // 2) Twitter CDN syndication tweet-result JSON
    try {
      const synRes = await fetch(
        `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(statusId)}&token=a`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (synRes.ok) {
        const syn = (await synRes.json()) as {
          text?: string;
          user?: { name?: string; screen_name?: string };
          favorite_count?: number;
          conversation_count?: number;
        };
        if (syn.text?.trim()) {
          return {
            platform: "x",
            url,
            authorName: syn.user?.name || `@${syn.user?.screen_name || handle}`,
            text: syn.text.trim(),
            provider: "x-syndication",
            metrics: {
              likes: Number(syn.favorite_count || 0),
              comments: Number(syn.conversation_count || 0),
              shares: 0,
              views: 0,
            },
          };
        }
      }
    } catch {
      // fallback to oEmbed
    }
  }

  // 3) Official free X/Twitter publish oEmbed
  const oeRes = await fetch(
    `https://publish.twitter.com/oembed?url=${encodeURIComponent(url)}&omit_script=1`,
    { signal: AbortSignal.timeout(10000) }
  );
  if (oeRes.ok) {
    const oe = (await oeRes.json()) as {
      html?: string;
      author_name?: string;
    };
    const text = decodeXmlEntities(oe.html || "");
    if (text.length > 15) {
      return {
        platform: "x",
        url,
        authorName: oe.author_name,
        text,
        provider: "x-oembed",
        metrics: { likes: 0, comments: 0, shares: 0, views: 0 },
      };
    }
  }

  throw new Error("Could not extract this X/Twitter post publicly. Ensure the account/post is public.");
}

async function extractFreeRedditPost(url: string): Promise<ExtractedSinglePost> {
  const clean = url.split("?")[0].replace(/\/$/, "");
  const jsonUrl = clean.endsWith(".json") ? clean : `${clean}/.json`;

  const res = await fetch(jsonUrl, {
    headers: { "User-Agent": "PostLok/1.0 (Content Research)" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Reddit post HTTP ${res.status}`);
  }

  const data = (await res.json()) as Array<{
    data?: {
      children?: Array<{
        data?: {
          title?: string;
          selftext?: string;
          author?: string;
          ups?: number;
          num_comments?: number;
        };
      }>;
    };
  }>;

  const post = data?.[0]?.data?.children?.[0]?.data;
  if (!post?.title && !post?.selftext) {
    throw new Error("Reddit post content was empty.");
  }

  const text = [post.title, post.selftext ? post.selftext.slice(0, 1800) : ""]
    .filter(Boolean)
    .join("\n\n")
    .trim();

  return {
    platform: "reddit",
    url,
    authorName: post.author ? `u/${post.author}` : undefined,
    title: post.title,
    text,
    provider: "reddit-json",
    metrics: {
      likes: Number(post.ups || 0),
      comments: Number(post.num_comments || 0),
      shares: 0,
      views: 0,
    },
  };
}

async function extractFreeBlueskyPost(url: string): Promise<ExtractedSinglePost> {
  const match = url.match(/bsky\.app\/profile\/([^/?#]+)\/post\/([^/?#]+)/i);
  if (!match) {
    throw new Error("Invalid Bluesky post URL.");
  }
  const actor = match[1];
  const rkey = match[2];

  const profileRes = await fetch(
    `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`,
    { signal: AbortSignal.timeout(10000) }
  );
  let did = actor;
  let displayName = actor;
  if (profileRes.ok) {
    const prof = (await profileRes.json()) as {
      did?: string;
      displayName?: string;
      handle?: string;
    };
    if (prof.did) did = prof.did;
    displayName = prof.displayName || prof.handle || actor;
  }

  const atUri = `at://${did}/app.bsky.feed.post/${rkey}`;
  const threadRes = await fetch(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(atUri)}&depth=0`,
    { signal: AbortSignal.timeout(10000) }
  );
  if (!threadRes.ok) {
    throw new Error(`Bluesky API HTTP ${threadRes.status}`);
  }
  const thread = (await threadRes.json()) as {
    thread?: {
      post?: {
        record?: { text?: string };
        likeCount?: number;
        replyCount?: number;
        repostCount?: number;
      };
    };
  };
  const p = thread.thread?.post;
  const text = p?.record?.text?.trim();
  if (!text) {
    throw new Error("Bluesky post text not found.");
  }

  return {
    platform: "bluesky",
    url,
    authorName: displayName,
    text,
    provider: "bluesky-public",
    metrics: {
      likes: Number(p?.likeCount || 0),
      comments: Number(p?.replyCount || 0),
      shares: Number(p?.repostCount || 0),
      views: 0,
    },
  };
}

async function extractViaFreeWebReader(
  url: string,
  platform: WatchlistPlatform
): Promise<ExtractedSinglePost> {
  if (/^https?:\/\/news\.google\.com\/rss\/articles\//i.test(url)) {
    throw new Error(
      "Google News RSS wrapper links cannot be scraped directly. Keep the headline text in 'From Idea' or open the publisher article link first."
    );
  }

  const readerUrl = `https://r.jina.ai/${url}`;
  const res = await fetch(readerUrl, {
    headers: { Accept: "text/plain" },
    signal: AbortSignal.timeout(14000),
  });
  if (!res.ok) {
    throw new Error(`Could not fetch public page (${res.status}).`);
  }

  const markdown = (await res.text()).slice(0, 6000).trim();
  const lower = markdown.toLowerCase();
  const loginWall =
    lower.includes("log into facebook") ||
    lower.includes("log in or sign up") ||
    lower.includes("you must log in to continue") ||
    (lower.includes("log in") && lower.includes("create new account"));

  if (markdown.length < 120 || loginWall) {
    throw new Error(
      `${platform} blocked public preview (login wall). Use a public YouTube, X/Twitter, Reddit, Bluesky, or article link—or paste the post text directly.`
    );
  }

  if (isGeminiConfigured()) {
    try {
      const schema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          authorName: { type: Type.STRING },
          postText: { type: Type.STRING },
        },
        required: ["postText"],
      };

      const { data } = await generateStructuredJson<{
        title?: string;
        authorName?: string;
        postText: string;
      }>({
        model: AI_MODELS.triage,
        fallbackModel: AI_MODELS.writerFallback,
        systemInstruction:
          "Extract ONLY main post/article body from webpage markdown; drop nav/cookies/login banners.",
        prompt: `${url}\n${compactWebMarkdown(markdown, 2600)}`,
        responseSchema: schema,
        temperature: 0.1,
        maxOutputTokens: 850,
        thinkingBudget: 0,
      });

      if (data.postText?.trim()) {
        return {
          platform,
          url,
          title: data.title?.trim() || undefined,
          authorName: data.authorName?.trim() || undefined,
          text: data.postText.trim(),
          provider: "free-web-reader",
          metrics: { likes: 0, comments: 0, shares: 0, views: 0 },
        };
      }
    } catch {
      // Fall back quickly to raw markdown text instead of stalling pipeline
    }
  }

  return {
    platform,
    url,
    text: markdown.slice(0, 2200),
    provider: "free-web-reader",
    metrics: { likes: 0, comments: 0, shares: 0, views: 0 },
  };
}

/**
 * 100% FREE single-post/video extractor for YouTube, X/Twitter, Reddit, Bluesky,
 * and public blog/social URLs.
 */
export async function extractSinglePostFromUrl(
  rawUrl: string
): Promise<ExtractedSinglePost> {
  const cleaned = rawUrl.trim();
  const normalizedUrl = /^https?:\/\//i.test(cleaned)
    ? cleaned
    : `https://${cleaned}`;

  try {
    new URL(normalizedUrl);
  } catch {
    throw new Error("Please enter a valid http:// or https:// post URL.");
  }

  const platform = detectPlatformFromPostUrl(normalizedUrl);

  if (platform === "youtube") {
    return extractFreeYouTubeVideoPost(normalizedUrl);
  }
  if (platform === "x") {
    try {
      return await extractFreeXPost(normalizedUrl);
    } catch (xErr) {
      return await extractViaFreeWebReader(normalizedUrl, "x").catch(() => {
        throw xErr;
      });
    }
  }
  if (platform === "reddit") {
    return extractFreeRedditPost(normalizedUrl);
  }
  if (platform === "bluesky") {
    return extractFreeBlueskyPost(normalizedUrl);
  }

  return extractViaFreeWebReader(normalizedUrl, platform);
}
