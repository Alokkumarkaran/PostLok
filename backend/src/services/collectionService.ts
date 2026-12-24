import mongoose from "mongoose";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import {
  AccountCollection,
  type IAccountCollection,
} from "../models/AccountCollection";
import { AgentRunLog } from "../models/AgentRunLog";
import { AnalyzedSourcePost } from "../models/AnalyzedSourcePost";
import { AutomationConfig } from "../models/AutomationConfig";
import { BrandVoice } from "../models/BrandVoice";
import { GeneratedPost } from "../models/GeneratedPost";
import { TrackedSource } from "../models/TrackedSource";
import {
  CREDENTIAL_AADS,
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from "../utils/secretCrypto";
import type {
  AccountCollectionDTO,
  CollectionPlatformStatusDTO,
  CollectionStatsDTO,
  CollectionVerifyResultDTO,
} from "../shared/types";
import {
  isFacebookConfigured,
  verifyFacebookConnection,
  type FacebookCredentials,
} from "./facebookPublisher";
import {
  isInstagramConfigured,
  isInstagramMediaPublicUrlReady,
  verifyInstagramConnection,
  type InstagramCredentials,
} from "./instagramPublisher";
import {
  getYouTubePrivacyStatus,
  isYouTubeConfigured,
  verifyYouTubeConnection,
  type YouTubeCredentials,
} from "./youtubePublisher";

export const DEFAULT_COLLECTION_COLOR = "#14b8a6";

export const COLLECTION_COLOR_PALETTE = [
  "#14b8a6", // Cyber Teal (PostLok Primary)
  "#d97706", // Brushed Copper (PostLok Metallic)
  "#10b981", // Emerald
  "#f59e0b", // Warm Gold
  "#0ea5e9", // Sky
  "#ec4899", // Pink
  "#ef4444", // Rose/Red
  "#0d9488", // Deep Teal
] as const;

declare global {
  var _postLokCollectionBootstrapDone: boolean | undefined;
  var _postLokCollectionBootstrapPromise: Promise<IAccountCollection> | undefined;
}

export function slugifyCollectionName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || `account-${Date.now()}`;
}

export function maskSecret(value?: string | null): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  if (clean.length <= 6) return "••••••";
  return `••••${clean.slice(-4)}`;
}

export function isValidObjectId(id?: string | null): boolean {
  if (!id) return false;
  return mongoose.Types.ObjectId.isValid(id) && String(new mongoose.Types.ObjectId(id)) === id;
}

async function backfillLegacyDocuments(defaultCollectionId: mongoose.Types.ObjectId) {
  const missingFilter = {
    $or: [{ collectionId: { $exists: false } }, { collectionId: null }],
  };

  await Promise.all([
    BrandVoice.updateMany(missingFilter, { $set: { collectionId: defaultCollectionId } }),
    TrackedSource.updateMany(missingFilter, { $set: { collectionId: defaultCollectionId } }),
    AnalyzedSourcePost.updateMany(missingFilter, {
      $set: { collectionId: defaultCollectionId },
    }),
    GeneratedPost.updateMany(missingFilter, { $set: { collectionId: defaultCollectionId } }),
    AgentRunLog.updateMany(missingFilter, { $set: { collectionId: defaultCollectionId } }),
    AutomationConfig.updateMany(
      { key: "default", $or: [{ collectionId: { $exists: false } }, { collectionId: null }] },
      { $set: { collectionId: defaultCollectionId } }
    ),
  ]);
}

/**
 * Ensures at least one default AccountCollection exists and transparently assigns
 * any legacy (pre-multi-account) MongoDB records to it so zero data is lost.
 */
export async function ensureDefaultCollection(): Promise<IAccountCollection> {
  await connectToDatabase();

  if (global._postLokCollectionBootstrapDone) {
    const existing =
      (await AccountCollection.findOne({ isDefault: true }).lean()) ||
      (await AccountCollection.findOne().sort({ createdAt: 1 }).lean());
    if (existing) {
      return existing as unknown as IAccountCollection;
    }
    global._postLokCollectionBootstrapDone = false;
  }

  if (global._postLokCollectionBootstrapPromise) {
    return global._postLokCollectionBootstrapPromise;
  }

  global._postLokCollectionBootstrapPromise = (async () => {
    try {
      let defaultDoc =
        (await AccountCollection.findOne({ isDefault: true })) ||
        (await AccountCollection.findOne().sort({ createdAt: 1 }));

      if (!defaultDoc) {
        // Seed default collection name from existing default BrandVoice if available
        const defaultVoice = await BrandVoice.findOne({ isDefault: true })
          .select("name pageHandle defaultLanguage defaultPlatform")
          .lean();

        const initialName = defaultVoice?.pageHandle?.trim() || "Main Account";
        const baseSlug = slugifyCollectionName(initialName);
        const existingSlug = await AccountCollection.findOne({ slug: baseSlug }).lean();
        const slug = existingSlug ? `${baseSlug}-main` : baseSlug;

        defaultDoc = await AccountCollection.create({
          name: initialName,
          slug,
          handle: defaultVoice?.pageHandle?.trim() || "",
          description: "Primary social media account collection",
          color: DEFAULT_COLLECTION_COLOR,
          isDefault: true,
          useEnvFallback: true,
          defaultLanguage: defaultVoice?.defaultLanguage || "Hindi",
          defaultPlatform: defaultVoice?.defaultPlatform || "facebook",
          publishPlatforms: ["facebook"],
          facebook: { pageId: "", pageAccessToken: "" },
          instagram: { accountId: "", accessToken: "" },
          youtube: {
            clientId: "",
            clientSecret: "",
            refreshToken: "",
            privacyStatus: getYouTubePrivacyStatus(),
            categoryId: process.env.YOUTUBE_CATEGORY_ID?.trim() || "22",
          },
        });
      } else if (!defaultDoc.isDefault) {
        defaultDoc.isDefault = true;
        await defaultDoc.save();
      }

      await backfillLegacyDocuments(defaultDoc._id as mongoose.Types.ObjectId);
      global._postLokCollectionBootstrapDone = true;
      return defaultDoc.toObject() as unknown as IAccountCollection;
    } finally {
      global._postLokCollectionBootstrapPromise = undefined;
    }
  })();

  return global._postLokCollectionBootstrapPromise;
}

export interface ResolvedCollectionCredentials {
  collectionId: string;
  collectionName: string;
  useEnvFallback: boolean;
  facebook: FacebookCredentials;
  instagram: InstagramCredentials;
  youtube: YouTubeCredentials;
  platformStatus: CollectionPlatformStatusDTO;
}

export function buildCredentialsFromCollection(
  col: Pick<
    IAccountCollection,
    "_id" | "name" | "useEnvFallback" | "facebook" | "instagram" | "youtube"
  >
): ResolvedCollectionCredentials {
  const allowEnv = Boolean(col.useEnvFallback);

  const ownFbPageId = decryptSecret(
    col.facebook?.pageId,
    CREDENTIAL_AADS.fbPageId
  );
  const ownFbToken = decryptSecret(
    col.facebook?.pageAccessToken,
    CREDENTIAL_AADS.fbToken
  );
  const envFbPageId = allowEnv ? process.env.FACEBOOK_PAGE_ID?.trim() || "" : "";
  const envFbToken = allowEnv ? process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim() || "" : "";

  const fbPageId = ownFbPageId || envFbPageId;
  const fbToken = ownFbToken || envFbToken;
  const fbSource: "collection" | "env" | "none" =
    ownFbPageId && ownFbToken
      ? "collection"
      : fbPageId && fbToken
        ? "env"
        : "none";

  const ownIgId = decryptSecret(
    col.instagram?.accountId,
    CREDENTIAL_AADS.igAccountId
  );
  const ownIgToken = decryptSecret(
    col.instagram?.accessToken,
    CREDENTIAL_AADS.igToken
  );
  const envIgId = allowEnv ? process.env.INSTAGRAM_ACCOUNT_ID?.trim() || "" : "";
  const envIgToken = allowEnv ? process.env.INSTAGRAM_ACCESS_TOKEN?.trim() || "" : "";

  const igId = ownIgId || envIgId;
  const igToken = ownIgToken || envIgToken;
  const igConfigured = isInstagramConfigured({
    accountId: igId,
    accessToken: igToken,
    fbPageId,
    fbAccessToken: fbToken,
  });

  const igSource: "collection" | "env" | "linked" | "none" =
    ownIgId && (ownIgToken || ownFbToken)
      ? "collection"
      : igId && (igToken || fbToken)
        ? envIgId
          ? "env"
          : "collection"
        : igConfigured.viaLinkedFacebookPage
          ? "linked"
          : "none";

  const ownYtClientId = decryptSecret(
    col.youtube?.clientId,
    CREDENTIAL_AADS.ytClientId
  );
  const ownYtClientSecret = decryptSecret(
    col.youtube?.clientSecret,
    CREDENTIAL_AADS.ytClientSecret
  );
  const ownYtRefreshToken = decryptSecret(
    col.youtube?.refreshToken,
    CREDENTIAL_AADS.ytRefreshToken
  );
  const envYtClientId = allowEnv ? process.env.YOUTUBE_CLIENT_ID?.trim() || "" : "";
  const envYtClientSecret = allowEnv ? process.env.YOUTUBE_CLIENT_SECRET?.trim() || "" : "";
  const envYtRefreshToken = allowEnv ? process.env.YOUTUBE_REFRESH_TOKEN?.trim() || "" : "";

  const ytClientId = ownYtClientId || envYtClientId;
  const ytClientSecret = ownYtClientSecret || envYtClientSecret;
  const ytRefreshToken = ownYtRefreshToken || envYtRefreshToken;
  const ytPrivacy = col.youtube?.privacyStatus
    ? getYouTubePrivacyStatus(col.youtube.privacyStatus)
    : getYouTubePrivacyStatus();
  const ytCategory =
    col.youtube?.categoryId?.trim() ||
    (allowEnv ? process.env.YOUTUBE_CATEGORY_ID?.trim() : "") ||
    "22";

  const ytSource: "collection" | "env" | "none" =
    ownYtClientId && ownYtClientSecret && ownYtRefreshToken
      ? "collection"
      : ytClientId && ytClientSecret && ytRefreshToken
        ? "env"
        : "none";

  const facebookCreds: FacebookCredentials = {
    pageId: fbPageId,
    pageAccessToken: fbToken,
  };
  const instagramCreds: InstagramCredentials = {
    accountId: igId,
    accessToken: igToken,
    fbPageId,
    fbAccessToken: fbToken,
  };
  const youtubeCreds: YouTubeCredentials = {
    clientId: ytClientId,
    clientSecret: ytClientSecret,
    refreshToken: ytRefreshToken,
    privacyStatus: ytPrivacy,
    categoryId: ytCategory,
  };

  return {
    collectionId: String(col._id),
    collectionName: col.name,
    useEnvFallback: allowEnv,
    facebook: facebookCreds,
    instagram: instagramCreds,
    youtube: youtubeCreds,
    platformStatus: {
      facebook: {
        configured: isFacebookConfigured(facebookCreds).configured,
        source: fbSource,
        pageId: fbPageId,
        hasToken: Boolean(fbToken),
        tokenMasked: maskSecret(fbToken),
      },
      instagram: {
        configured: igConfigured.configured,
        source: igSource,
        accountId: igId,
        hasToken: Boolean(igToken || fbToken),
        tokenMasked: maskSecret(igToken || (igConfigured.viaLinkedFacebookPage ? fbToken : "")),
        viaLinkedFacebookPage: igConfigured.viaLinkedFacebookPage,
        mediaPublicUrlReady: isInstagramMediaPublicUrlReady(),
      },
      youtube: {
        configured: isYouTubeConfigured(youtubeCreds).configured,
        source: ytSource,
        hasClientId: Boolean(ytClientId),
        clientIdMasked: maskSecret(ytClientId),
        hasClientSecret: Boolean(ytClientSecret),
        hasRefreshToken: Boolean(ytRefreshToken),
        privacyStatus: ytPrivacy,
        categoryId: ytCategory,
      },
    },
  };
}

export async function resolveCollectionCredentials(
  collectionId?: string | mongoose.Types.ObjectId | null
): Promise<ResolvedCollectionCredentials> {
  if (!isMongoConfigured()) {
    return buildCredentialsFromCollection({
      _id: "default" as unknown as mongoose.Types.ObjectId,
      name: "Main Account",
      useEnvFallback: true,
      facebook: { pageId: "", pageAccessToken: "" },
      instagram: { accountId: "", accessToken: "" },
      youtube: {
        clientId: "",
        clientSecret: "",
        refreshToken: "",
        privacyStatus: getYouTubePrivacyStatus(),
        categoryId: process.env.YOUTUBE_CATEGORY_ID?.trim() || "22",
      },
    });
  }

  await connectToDatabase();
  const idStr = collectionId ? String(collectionId) : "";
  const col =
    idStr && isValidObjectId(idStr)
      ? await AccountCollection.findById(idStr).lean()
      : null;

  const effective = col || (await ensureDefaultCollection());
  return buildCredentialsFromCollection(
    effective as unknown as IAccountCollection
  );
}

export function getAutomationConfigKey(
  collectionId: string,
  isDefault = false
): string {
  return isDefault ? "default" : `col:${collectionId}`;
}

export async function buildCollectionStatsMap(
  collections: IAccountCollection[]
): Promise<Map<string, CollectionStatsDTO>> {
  const map = new Map<string, CollectionStatsDTO>();
  if (collections.length === 0) return map;

  const ids = collections.map((c) => new mongoose.Types.ObjectId(String(c._id)));

  const [postAgg, sourceAgg, voiceAgg, configs] = await Promise.all([
    GeneratedPost.aggregate<{
      _id: mongoose.Types.ObjectId;
      total: number;
      ready: number;
      posted: number;
      scheduled: number;
    }>([
      { $match: { collectionId: { $in: ids } } },
      {
        $group: {
          _id: "$collectionId",
          total: { $sum: 1 },
          ready: { $sum: { $cond: [{ $eq: ["$status", "ready"] }, 1, 0] } },
          posted: { $sum: { $cond: [{ $eq: ["$status", "posted"] }, 1, 0] } },
          scheduled: { $sum: { $cond: [{ $eq: ["$status", "scheduled"] }, 1, 0] } },
        },
      },
    ]),
    TrackedSource.aggregate<{
      _id: mongoose.Types.ObjectId;
      total: number;
      active: number;
    }>([
      { $match: { collectionId: { $in: ids } } },
      {
        $group: {
          _id: "$collectionId",
          total: { $sum: 1 },
          active: { $sum: { $cond: ["$isActive", 1, 0] } },
        },
      },
    ]),
    BrandVoice.aggregate<{ _id: mongoose.Types.ObjectId; total: number }>([
      { $match: { collectionId: { $in: ids } } },
      { $group: { _id: "$collectionId", total: { $sum: 1 } } },
    ]),
    AutomationConfig.find({
      $or: [{ collectionId: { $in: ids } }, { key: "default" }],
    })
      .select(
        "key collectionId isEnabled scheduleMode intervalMinutes dailyTimes isRunning lastRunAt"
      )
      .lean(),
  ]);

  const postMap = new Map(postAgg.map((r) => [String(r._id), r]));
  const srcMap = new Map(sourceAgg.map((r) => [String(r._id), r]));
  const voiceMap = new Map(voiceAgg.map((r) => [String(r._id), r]));

  for (const col of collections) {
    const id = String(col._id);
    const p = postMap.get(id);
    const s = srcMap.get(id);
    const v = voiceMap.get(id);
    const cfg = configs.find(
      (c) =>
        (c.collectionId && String(c.collectionId) === id) ||
        (col.isDefault && c.key === "default")
    );

    map.set(id, {
      totalPosts: p?.total ?? 0,
      readyPosts: p?.ready ?? 0,
      publishedPosts: p?.posted ?? 0,
      scheduledPosts: p?.scheduled ?? 0,
      sourcesCount: s?.total ?? 0,
      activeSourcesCount: s?.active ?? 0,
      voicesCount: v?.total ?? 0,
      autoPilotEnabled: Boolean(
        cfg?.isEnabled &&
          ((cfg?.scheduleMode === "daily_times" &&
            (cfg?.dailyTimes?.length ?? 0) > 0) ||
            (cfg?.intervalMinutes ?? 0) > 0)
      ),
      autoPilotRunning: Boolean(cfg?.isRunning),
      autoPilotIntervalMinutes: cfg?.intervalMinutes ?? 0,
      lastRunAt: cfg?.lastRunAt ? new Date(cfg.lastRunAt).toISOString() : null,
    });
  }

  return map;
}

function hasAnyPlaintextCredential(col: IAccountCollection): boolean {
  const fields = [
    col.facebook?.pageId,
    col.facebook?.pageAccessToken,
    col.instagram?.accountId,
    col.instagram?.accessToken,
    col.youtube?.clientId,
    col.youtube?.clientSecret,
    col.youtube?.refreshToken,
  ];
  return fields.some((v) => Boolean(v?.trim()) && !isEncryptedSecret(v));
}

async function encryptLegacyCollectionAtRest(col: IAccountCollection): Promise<void> {
  if (!hasAnyPlaintextCredential(col)) return;
  try {
    await AccountCollection.findByIdAndUpdate(col._id, {
      $set: {
        "facebook.pageId": encryptSecret(col.facebook?.pageId, CREDENTIAL_AADS.fbPageId),
        "facebook.pageAccessToken": encryptSecret(
          col.facebook?.pageAccessToken,
          CREDENTIAL_AADS.fbToken
        ),
        "instagram.accountId": encryptSecret(
          col.instagram?.accountId,
          CREDENTIAL_AADS.igAccountId
        ),
        "instagram.accessToken": encryptSecret(
          col.instagram?.accessToken,
          CREDENTIAL_AADS.igToken
        ),
        "youtube.clientId": encryptSecret(
          col.youtube?.clientId,
          CREDENTIAL_AADS.ytClientId
        ),
        "youtube.clientSecret": encryptSecret(
          col.youtube?.clientSecret,
          CREDENTIAL_AADS.ytClientSecret
        ),
        "youtube.refreshToken": encryptSecret(
          col.youtube?.refreshToken,
          CREDENTIAL_AADS.ytRefreshToken
        ),
      },
    });
  } catch {
    // non-fatal background encryption migration
  }
}

export function serializeCollection(
  col: IAccountCollection,
  stats?: CollectionStatsDTO
): AccountCollectionDTO {
  const creds = buildCredentialsFromCollection(col);
  return {
    _id: String(col._id),
    name: col.name,
    slug: col.slug,
    handle: col.handle || "",
    description: col.description || "",
    color: col.color || DEFAULT_COLLECTION_COLOR,
    isDefault: Boolean(col.isDefault),
    useEnvFallback: Boolean(col.useEnvFallback),
    defaultLanguage: col.defaultLanguage || "Hindi",
    defaultPlatform: col.defaultPlatform || "facebook",
    publishPlatforms:
      Array.isArray(col.publishPlatforms) && col.publishPlatforms.length > 0
        ? col.publishPlatforms
        : ["facebook"],
    platforms: creds.platformStatus,
    encryptedAtRest: !hasAnyPlaintextCredential(col),
    stats: stats || {
      totalPosts: 0,
      readyPosts: 0,
      publishedPosts: 0,
      scheduledPosts: 0,
      sourcesCount: 0,
      activeSourcesCount: 0,
      voicesCount: 0,
      autoPilotEnabled: false,
      autoPilotRunning: false,
      autoPilotIntervalMinutes: 0,
      lastRunAt: null,
    },
    createdAt: col.createdAt ? new Date(col.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: col.updatedAt ? new Date(col.updatedAt).toISOString() : new Date().toISOString(),
  };
}

export async function listCollectionsWithStats(): Promise<AccountCollectionDTO[]> {
  if (!isMongoConfigured()) {
    const mock = buildCredentialsFromCollection({
      _id: "default" as unknown as mongoose.Types.ObjectId,
      name: "Main Account",
      useEnvFallback: true,
      facebook: { pageId: "", pageAccessToken: "" },
      instagram: { accountId: "", accessToken: "" },
      youtube: {
        clientId: "",
        clientSecret: "",
        refreshToken: "",
        privacyStatus: getYouTubePrivacyStatus(),
        categoryId: process.env.YOUTUBE_CATEGORY_ID?.trim() || "22",
      },
    });
    return [
      {
        _id: "default",
        name: "Main Account",
        slug: "main-account",
        handle: "",
        description: "Configure MONGODB_URI to create multiple isolated account collections.",
        color: DEFAULT_COLLECTION_COLOR,
        isDefault: true,
        useEnvFallback: true,
        defaultLanguage: "Hindi",
        defaultPlatform: "facebook",
        publishPlatforms: ["facebook"],
        platforms: mock.platformStatus,
        stats: {
          totalPosts: 0,
          readyPosts: 0,
          publishedPosts: 0,
          scheduledPosts: 0,
          sourcesCount: 0,
          activeSourcesCount: 0,
          voicesCount: 0,
          autoPilotEnabled: false,
          autoPilotRunning: false,
          autoPilotIntervalMinutes: 0,
          lastRunAt: null,
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
  }

  await ensureDefaultCollection();
  const docs = (await AccountCollection.find({})
    .sort({ isDefault: -1, createdAt: 1 })
    .lean()) as unknown as IAccountCollection[];

  // Transparently upgrade any legacy unencrypted credential records in MongoDB to AES-256-GCM
  for (const d of docs) {
    if (hasAnyPlaintextCredential(d)) {
      void encryptLegacyCollectionAtRest(d);
    }
  }

  const statsMap = await buildCollectionStatsMap(docs);
  return docs.map((d) => serializeCollection(d, statsMap.get(String(d._id))));
}

export async function verifyCollectionPlatforms(
  collectionId: string
): Promise<CollectionVerifyResultDTO> {
  const resolved = await resolveCollectionCredentials(collectionId);
  const fbCfg = isFacebookConfigured(resolved.facebook);
  const igCfg = isInstagramConfigured(resolved.instagram);
  const ytCfg = isYouTubeConfigured(resolved.youtube);

  const [fbRes, igRes, ytRes] = await Promise.all([
    fbCfg.configured ? verifyFacebookConnection(resolved.facebook) : Promise.resolve(null),
    igCfg.configured ? verifyInstagramConnection(resolved.instagram) : Promise.resolve(null),
    ytCfg.configured ? verifyYouTubeConnection(resolved.youtube) : Promise.resolve(null),
  ]);

  return {
    facebook: {
      configured: fbCfg.configured,
      ok: Boolean(fbRes?.ok),
      pageId: fbRes?.pageId,
      pageName: fbRes?.pageName,
      tokenType: fbRes?.tokenType,
      message: fbRes?.message || "Facebook Page not configured for this collection.",
    },
    instagram: {
      configured: igCfg.configured,
      ok: Boolean(igRes?.ok),
      igAccountId: igRes?.igAccountId,
      username: igRes?.username,
      name: igRes?.name,
      message: igRes?.message || "Instagram not configured for this collection.",
    },
    youtube: {
      configured: ytCfg.configured,
      ok: Boolean(ytRes?.ok),
      channelId: ytRes?.channelId,
      channelTitle: ytRes?.channelTitle,
      message: ytRes?.message || "YouTube Shorts not configured for this collection.",
    },
  };
}
