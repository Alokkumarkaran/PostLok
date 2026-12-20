/**
 * Centralized server-only environment accessors.
 * Never import this file inside client ("use client") components.
 */
export const serverEnv = {
  get mongodbUri(): string {
    return process.env.MONGODB_URI?.trim() || "";
  },
  get geminiApiKey(): string {
    return process.env.GEMINI_API_KEY?.trim() || "";
  },
  get cloudflareImageApiUrl(): string {
    return process.env.CLOUDFLARE_IMAGE_API_URL?.trim() || "";
  },
  get cloudflareImageApiKey(): string {
    return process.env.CLOUDFLARE_IMAGE_API_KEY?.trim() || "";
  },
  get facebookPageId(): string {
    return process.env.FACEBOOK_PAGE_ID?.trim() || "";
  },
  get facebookPageAccessToken(): string {
    return process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim() || "";
  },
  get instagramAccountId(): string {
    return process.env.INSTAGRAM_ACCOUNT_ID?.trim() || "";
  },
  get instagramAccessToken(): string {
    return process.env.INSTAGRAM_ACCESS_TOKEN?.trim() || "";
  },
  get youtubeClientId(): string {
    return process.env.YOUTUBE_CLIENT_ID?.trim() || "";
  },
  get youtubeClientSecret(): string {
    return process.env.YOUTUBE_CLIENT_SECRET?.trim() || "";
  },
  get youtubeRefreshToken(): string {
    return process.env.YOUTUBE_REFRESH_TOKEN?.trim() || "";
  },
  get publicBackendUrl(): string {
    return (
      process.env.PUBLIC_BACKEND_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      ""
    ).replace(/\/+$/, "");
  },
  get cronSecret(): string {
    return process.env.CRON_SECRET?.trim() || "";
  },
  get scrapeCreatorsApiKey(): string {
    return process.env.SCRAPECREATORS_API_KEY?.trim() || "";
  },
  get apifyApiToken(): string {
    return process.env.APIFY_API_TOKEN?.trim() || "";
  },
};
