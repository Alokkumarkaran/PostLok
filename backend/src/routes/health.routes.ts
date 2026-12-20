import { Router } from "express";
import { isGeminiConfigured } from "../ai/genai";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import {
  resolveRequestUser,
  type AuthenticatedRequest,
} from "../middleware/authMiddleware";
import { extractRequestedCollectionId } from "../middleware/collectionMiddleware";
import { resolveCollectionCredentials } from "../services/collectionService";
import {
  isFacebookConfigured,
  verifyFacebookConnection,
} from "../services/facebookPublisher";
import { isCloudflareImageConfigured } from "../services/imageService";
import {
  isInstagramConfigured,
  verifyInstagramConnection,
} from "../services/instagramPublisher";
import {
  isYouTubeConfigured,
  verifyYouTubeConnection,
} from "../services/youtubePublisher";
import { AI_MODELS } from "../shared/constants";
import type { IntegrationHealth } from "../shared/types";
import { asyncHandler } from "../utils/apiHelpers";

export const healthRouter = Router();

healthRouter.get(
  "/",
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const authUser = await resolveRequestUser(req);
    if (!authUser) {
      // Public liveness ping only (for Render/Docker health checks) — hides integration details until authenticated
      return res.json({
        status: "ok",
        service: "postlok-backend",
      });
    }

    const verifyMeta = req.query.verifyMeta === "1";

    const mongoConfigured = isMongoConfigured();
    let mongoConnected = false;
    let mongoMessage = "MONGODB_URI not set in backend/.env.";

    if (mongoConfigured) {
      try {
        await connectToDatabase();
        mongoConnected = true;
        mongoMessage = "Connected to MongoDB Atlas.";
      } catch (err) {
        mongoMessage =
          err instanceof Error
            ? `MongoDB connection error: ${err.message}`
            : "Failed to connect to MongoDB Atlas.";
      }
    }

    const geminiConfigured = isGeminiConfigured();
    const scrapeCreatorsConfigured = Boolean(
      process.env.SCRAPECREATORS_API_KEY?.trim()
    );
    const apifyConfigured = Boolean(process.env.APIFY_API_TOKEN?.trim());
    const scraperMode: IntegrationHealth["scraper"]["mode"] =
      scrapeCreatorsConfigured
        ? "scrapecreators"
        : apifyConfigured
          ? "apify"
          : "demo-fallback";

    const requestedCollectionId = extractRequestedCollectionId(req);
    const resolvedCreds = mongoConnected
      ? await resolveCollectionCredentials(requestedCollectionId || undefined).catch(() => null)
      : null;

    const fb = isFacebookConfigured(resolvedCreds?.facebook);
    const ig = isInstagramConfigured(resolvedCreds?.instagram);
    const yt = isYouTubeConfigured(resolvedCreds?.youtube);
    const cloudflareImageConfigured = isCloudflareImageConfigured();
    const [liveMeta, liveInstagram, liveYouTube] = await Promise.all([
      verifyMeta && fb.configured
        ? verifyFacebookConnection(resolvedCreds?.facebook)
        : Promise.resolve(undefined),
      verifyMeta && ig.configured
        ? verifyInstagramConnection(resolvedCreds?.instagram)
        : Promise.resolve(undefined),
      verifyMeta && yt.configured
        ? verifyYouTubeConnection(resolvedCreds?.youtube)
        : Promise.resolve(undefined),
    ]);

    const cronConfigured = Boolean(
      process.env.CRON_SECRET?.trim() &&
        process.env.CRON_SECRET.trim() !== "change_me_to_a_long_random_secret"
    );

    const health: IntegrationHealth = {
      mongodb: {
        configured: mongoConfigured,
        connected: mongoConnected,
        message: mongoMessage,
      },
      gemini: {
        configured: geminiConfigured,
        message: geminiConfigured
          ? "GEMINI_API_KEY detected on backend server."
          : "GEMINI_API_KEY missing. Required for AI copywriting, agent analysis, and visuals.",
        models: {
          triage: AI_MODELS.triage,
          writerPrimary: AI_MODELS.writerPrimary,
          writerFallback: AI_MODELS.writerFallback,
          imageDefault: AI_MODELS.imageDefault,
        },
      },
      cloudflareImage: {
        configured: cloudflareImageConfigured,
        message: cloudflareImageConfigured
          ? "Cloudflare Workers AI FLUX.1 Schnell configured server-side as primary image engine."
          : "Optional: set CLOUDFLARE_IMAGE_API_URL & CLOUDFLARE_IMAGE_API_KEY in backend/.env for free FLUX.1 Schnell image generation.",
      },
      scraper: {
        scrapeCreatorsConfigured,
        apifyConfigured,
        mode: scraperMode,
        message: scrapeCreatorsConfigured
          ? "ScrapeCreators API active for live public post fetching."
          : apifyConfigured
            ? "Apify API active for live public post fetching."
            : "100% Free Native Fetchers active (YouTube RSS, Bluesky API, Reddit JSON, Substack/RSS, Jina Web Reader + Gemini).",
      },
      facebook: {
        configured: fb.configured,
        pageIdPresent: fb.pageIdPresent,
        tokenPresent: fb.tokenPresent,
        graphVersion: "v26.0",
        message: fb.configured
          ? "Meta Graph API v26.0 Page credentials configured."
          : "Set FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN for 1-click Page publishing & scheduling.",
        liveVerification: liveMeta,
      },
      instagram: {
        configured: ig.configured,
        accountIdPresent: ig.accountIdPresent,
        viaLinkedFacebookPage: ig.viaLinkedFacebookPage,
        mediaPublicUrlReady: ig.mediaPublicUrlReady,
        message: ig.configured
          ? ig.mediaPublicUrlReady
            ? "Instagram Business/Reels Graph API ready."
            : "Instagram linked, but set IMAGE_STORAGE_PROVIDER=cloudinary or PUBLIC_BACKEND_URL=https://... so Instagram can fetch media."
          : "Link an Instagram Professional account to FACEBOOK_PAGE_ID or set INSTAGRAM_ACCOUNT_ID + INSTAGRAM_ACCESS_TOKEN.",
        liveVerification: liveInstagram,
      },
      youtube: {
        configured: yt.configured,
        clientIdPresent: yt.clientIdPresent,
        clientSecretPresent: yt.clientSecretPresent,
        refreshTokenPresent: yt.refreshTokenPresent,
        privacyStatus: yt.privacyStatus,
        message: yt.configured
          ? `YouTube Data API v3 ready (${yt.privacyStatus} Shorts uploads).`
          : "Set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, and YOUTUBE_REFRESH_TOKEN for free YouTube Shorts uploads.",
        liveVerification: liveYouTube,
      },
      cron: {
        configured: cronConfigured,
        message: cronConfigured
          ? "CRON_SECRET configured for /api/cron/agent."
          : "Set a strong CRON_SECRET in backend/.env to protect /api/cron/agent.",
      },
    };

    return res.json(health);
  })
);
