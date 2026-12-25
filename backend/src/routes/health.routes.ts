import { Router } from "express";
import fsSync from "node:fs";
import ffmpegStatic from "ffmpeg-static";
import {
  getGeminiCircuitStatus,
  getGeminiTokenStats,
  isGeminiConfigured,
} from "../ai/genai";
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
import { getHfVideoSpaceStatus } from "../services/hfVideoService";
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
          ? "Meta Graph API v26.0 Page credentials configured in this collection."
          : "Open Accounts (/collections) -> Edit -> Facebook Page to connect your Page ID and Token.",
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
          : "Open Accounts (/collections) -> Edit -> Instagram or link an Instagram Professional account to this collection's Facebook Page.",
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
          : "Open Accounts (/collections) -> Edit -> YouTube Shorts to connect Google OAuth credentials.",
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

/**
 * Authenticated runtime diagnostics for local & deployed environments:
 * Gemini circuit breakers + token usage, Cloudflare FLUX, FFmpeg, and Voice-Clone status.
 */
healthRouter.get(
  "/pipeline",
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const authUser = await resolveRequestUser(req);
    if (!authUser) {
      return res.status(401).json({ error: "Authentication required." });
    }

    const customFfmpeg = process.env.FFMPEG_PATH?.trim();
    const ffmpegAvailable = Boolean(
      (customFfmpeg && fsSync.existsSync(customFfmpeg)) ||
        (ffmpegStatic && fsSync.existsSync(ffmpegStatic))
    );

    const localTtsUrl = process.env.LOCAL_TTS_URL?.trim() || "";
    let voiceClone: {
      configured: boolean;
      reachable: boolean;
      loaded: boolean;
      mode: "voice-clone" | "edge-neural";
    } = {
      configured: Boolean(localTtsUrl),
      reachable: false,
      loaded: false,
      mode: "edge-neural",
    };

    if (localTtsUrl) {
      const healthUrl = localTtsUrl.replace(/\/tts\/?$/i, "/health");
      try {
        const hRes = await fetch(healthUrl, { signal: AbortSignal.timeout(2000) });
        if (hRes.ok) {
          const hJson = (await hRes.json().catch(() => ({}))) as { loaded?: boolean };
          voiceClone = {
            configured: true,
            reachable: true,
            loaded: Boolean(hJson.loaded),
            mode: hJson.loaded ? "voice-clone" : "edge-neural",
          };
        }
      } catch {
        voiceClone = {
          configured: true,
          reachable: false,
          loaded: false,
          mode: "edge-neural",
        };
      }
    }

    return res.json({
      environment: process.env.NODE_ENV || "development",
      timestamp: new Date().toISOString(),
      gemini: {
        configured: isGeminiConfigured(),
        primaryWriter: AI_MODELS.writerPrimary,
        stableFallback: AI_MODELS.writerStable,
        openCircuits: getGeminiCircuitStatus(),
        tokenStats: getGeminiTokenStats(),
      },
      visuals: {
        cloudflareFluxConfigured: isCloudflareImageConfigured(),
        mode: "sequential-one-by-one",
        hfAiMotionVideo: getHfVideoSpaceStatus(),
      },
      audio: {
        voiceClone,
        fallbackVoiceEngine: "edge-neural-bold-male",
      },
      video: {
        ffmpegAvailable,
        transitionSfx: "disabled",
        musicBed: "dynamic-sidechain-ducked",
      },
    });
  })
);
