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
