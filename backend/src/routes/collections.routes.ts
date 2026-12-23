import { Router } from "express";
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
  buildCollectionStatsMap,
  COLLECTION_COLOR_PALETTE,
  DEFAULT_COLLECTION_COLOR,
  isValidObjectId,
  listCollectionsWithStats,
  serializeCollection,
  slugifyCollectionName,
  verifyCollectionPlatforms,
} from "../services/collectionService";
import {
  cleanupUnreferencedGeneratedAssets,
  extractGeneratedAssetPaths,
} from "../services/cleanupService";
import { normalizePublishPlatforms } from "../services/multiPlatformPublisher";
import type {
  ContentLanguage,
  PublishTargetPlatform,
  SocialPlatform,
} from "../shared/constants";
import { asyncHandler } from "../utils/apiHelpers";
import { CREDENTIAL_AADS, encryptSecret } from "../utils/secretCrypto";
import {
  decryptCredentialsEnvelope,
  getTransportPublicKeyInfo,
  TransportKeyMismatchError,
  type DecryptedCredentialsBundle,
  type EncryptedCredentialsEnvelope,
} from "../utils/transportCrypto";

export const collectionsRouter = Router();

interface CollectionWriteBody {
  name?: string;
  handle?: string;
  description?: string;
  color?: string;
  defaultLanguage?: ContentLanguage;
  defaultPlatform?: SocialPlatform;
  publishPlatforms?: PublishTargetPlatform[];
  useEnvFallback?: boolean;
  encryptedCredentialsEnvelope?: EncryptedCredentialsEnvelope;
  facebook?: {
    pageId?: string;
    pageAccessToken?: string;
    clearToken?: boolean;
  };
  instagram?: {
    accountId?: string;
    accessToken?: string;
    clearToken?: boolean;
  };
  youtube?: {
    clientId?: string;
    clientSecret?: string;
    refreshToken?: string;
    clearClientSecret?: boolean;
    clearRefreshToken?: boolean;
    privacyStatus?: "public" | "unlisted" | "private";
    categoryId?: string;
  };
}

function unwrapCredentialBundle(body: CollectionWriteBody): DecryptedCredentialsBundle {
  if (body.encryptedCredentialsEnvelope) {
    return decryptCredentialsEnvelope(body.encryptedCredentialsEnvelope);
  }
  const hasRawSecrets = Boolean(
    body.facebook?.pageAccessToken?.trim() ||
      body.instagram?.accessToken?.trim() ||
      body.youtube?.clientSecret?.trim() ||
      body.youtube?.refreshToken?.trim()
  );
  if (hasRawSecrets && process.env.ALLOW_PLAINTEXT_CREDENTIALS !== "1") {
    throw new Error(
      "Plaintext tokens/secrets are rejected. Submit credentials inside encryptedCredentialsEnvelope."
    );
  }
  return {
    facebook: body.facebook,
    instagram: body.instagram,
    youtube: body.youtube,
  };
}

async function generateUniqueSlug(name: string, excludeId?: string): Promise<string> {
  const base = slugifyCollectionName(name);
  let candidate = base;
  let counter = 2;

  while (true) {
    const query: Record<string, unknown> = { slug: candidate };
    if (excludeId && isValidObjectId(excludeId)) {
      query._id = { $ne: excludeId };
    }
    const exists = await AccountCollection.findOne(query).select("_id").lean();
    if (!exists) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

collectionsRouter.get(
  "/transport-key",
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    return res.json(getTransportPublicKeyInfo());
  })
);

collectionsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const collections = await listCollectionsWithStats();
    return res.json({
      collections,
      palette: COLLECTION_COLOR_PALETTE,
      dbConfigured: isMongoConfigured(),
    });
  })
);

collectionsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!isMongoConfigured()) {
      return res.status(503).json({ error: "MongoDB is not configured." });
    }
    const id = String(req.params.id || "");
    if (!isValidObjectId(id)) {
      return res.status(404).json({ error: "Account collection not found." });
    }
    await connectToDatabase();
    const doc = (await AccountCollection.findById(
      id
    ).lean()) as unknown as IAccountCollection | null;
    if (!doc) {
      return res.status(404).json({ error: "Account collection not found." });
    }
    const statsMap = await buildCollectionStatsMap([doc]);
    return res.json({
      collection: serializeCollection(doc, statsMap.get(String(doc._id))),
    });
  })
);

collectionsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    if (!isMongoConfigured()) {
      return res.status(503).json({
        error: "MONGODB_URI must be configured to create multiple account collections.",
      });
    }
    await connectToDatabase();
    const body = (req.body || {}) as CollectionWriteBody;
    const name = body.name?.trim();
    if (!name) {
      return res.status(400).json({ error: "Collection name is required." });
    }

    let credsBundle: DecryptedCredentialsBundle;
    try {
      credsBundle = unwrapCredentialBundle(body);
    } catch (err) {
      if (err instanceof TransportKeyMismatchError) {
        return res.status(409).json({
          error: err.message,
          code: "TRANSPORT_KEY_EXPIRED",
        });
      }
      return res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : "Could not decrypt encrypted credentials envelope.",
      });
    }

    const slug = await generateUniqueSlug(name);
    const existingCount = await AccountCollection.countDocuments({});
    const isFirst = existingCount === 0;
    const pickedColor =
      body.color?.trim() ||
      COLLECTION_COLOR_PALETTE[existingCount % COLLECTION_COLOR_PALETTE.length] ||
      DEFAULT_COLLECTION_COLOR;

    const created = await AccountCollection.create({
      name,
      slug,
      handle: body.handle?.trim() || "",
      description: body.description?.trim() || "",
      color: pickedColor,
      isDefault: isFirst,
      useEnvFallback: false,
      defaultLanguage: body.defaultLanguage || "Hindi",
      defaultPlatform: body.defaultPlatform || "facebook",
      publishPlatforms: normalizePublishPlatforms(body.publishPlatforms, ["facebook"]),
      facebook: {
        pageId: encryptSecret(credsBundle.facebook?.pageId, CREDENTIAL_AADS.fbPageId),
        pageAccessToken: encryptSecret(
          credsBundle.facebook?.pageAccessToken,
          CREDENTIAL_AADS.fbToken
        ),
      },
      instagram: {
        accountId: encryptSecret(
          credsBundle.instagram?.accountId,
          CREDENTIAL_AADS.igAccountId
        ),
        accessToken: encryptSecret(
          credsBundle.instagram?.accessToken,
          CREDENTIAL_AADS.igToken
        ),
      },
      youtube: {
        clientId: encryptSecret(
          credsBundle.youtube?.clientId,
          CREDENTIAL_AADS.ytClientId
        ),
        clientSecret: encryptSecret(
          credsBundle.youtube?.clientSecret,
          CREDENTIAL_AADS.ytClientSecret
        ),
        refreshToken: encryptSecret(
          credsBundle.youtube?.refreshToken,
          CREDENTIAL_AADS.ytRefreshToken
        ),
        privacyStatus:
          credsBundle.youtube?.privacyStatus === "private" ||
          credsBundle.youtube?.privacyStatus === "unlisted"
            ? credsBundle.youtube.privacyStatus
            : "public",
        categoryId: credsBundle.youtube?.categoryId?.trim() || "22",
      },
    });

    // Provision an isolated AutomationConfig for this collection immediately
    await AutomationConfig.findOneAndUpdate(
      { key: `col:${String(created._id)}` },
      {
        $setOnInsert: {
          key: `col:${String(created._id)}`,
          collectionId: created._id,
          isEnabled: false,
          intervalMinutes: 0,
          targetLanguage: created.defaultLanguage,
          publishPlatforms: created.publishPlatforms,
        },
      },
      { upsert: true }
    );

    const plain = created.toObject() as unknown as IAccountCollection;
    const statsMap = await buildCollectionStatsMap([plain]);
    return res.status(201).json({
      collection: serializeCollection(plain, statsMap.get(String(plain._id))),
    });
  })
);

collectionsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!isMongoConfigured()) {
      return res.status(503).json({ error: "MongoDB is not configured." });
    }
    const id = String(req.params.id || "");
    if (!isValidObjectId(id)) {
      return res.status(404).json({ error: "Account collection not found." });
    }

    await connectToDatabase();
    const existing = await AccountCollection.findById(id);
    if (!existing) {
      return res.status(404).json({ error: "Account collection not found." });
    }

    const body = (req.body || {}) as CollectionWriteBody;
    let credsBundle: DecryptedCredentialsBundle;
    try {
      credsBundle = unwrapCredentialBundle(body);
    } catch (err) {
      if (err instanceof TransportKeyMismatchError) {
        return res.status(409).json({
          error: err.message,
          code: "TRANSPORT_KEY_EXPIRED",
        });
      }
      return res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : "Could not decrypt encrypted credentials envelope.",
      });
    }

    if (typeof body.name === "string" && body.name.trim()) {
      existing.name = body.name.trim();
      existing.slug = await generateUniqueSlug(existing.name, id);
    }
    if (typeof body.handle === "string") {
      existing.handle = body.handle.trim();
    }
    if (typeof body.description === "string") {
      existing.description = body.description.trim();
    }
    if (typeof body.color === "string" && body.color.trim()) {
      existing.color = body.color.trim();
    }
    if (body.defaultLanguage) {
      existing.defaultLanguage = body.defaultLanguage;
    }
    if (body.defaultPlatform) {
      existing.defaultPlatform = body.defaultPlatform;
    }
    if (Array.isArray(body.publishPlatforms)) {
      existing.publishPlatforms = normalizePublishPlatforms(body.publishPlatforms, [
        "facebook",
      ]);
    }
    if (typeof body.useEnvFallback === "boolean") {
      existing.useEnvFallback = body.useEnvFallback;
    }

    // Ensure any pre-existing plaintext fields are also encrypted at rest cleanly
    if (existing.facebook.pageId) {
      existing.facebook.pageId = encryptSecret(existing.facebook.pageId, CREDENTIAL_AADS.fbPageId);
    }
    if (existing.facebook.pageAccessToken) {
      existing.facebook.pageAccessToken = encryptSecret(
        existing.facebook.pageAccessToken,
        CREDENTIAL_AADS.fbToken
      );
    }
    if (credsBundle.facebook) {
      if (typeof credsBundle.facebook.pageId === "string") {
        existing.facebook.pageId = encryptSecret(
          credsBundle.facebook.pageId,
          CREDENTIAL_AADS.fbPageId
        );
      }
      if (credsBundle.facebook.clearToken) {
        existing.facebook.pageAccessToken = "";
      } else if (
        typeof credsBundle.facebook.pageAccessToken === "string" &&
        credsBundle.facebook.pageAccessToken.trim()
      ) {
        existing.facebook.pageAccessToken = encryptSecret(
          credsBundle.facebook.pageAccessToken,
          CREDENTIAL_AADS.fbToken
        );
      }
      existing.markModified("facebook");
    }

    if (existing.instagram.accountId) {
      existing.instagram.accountId = encryptSecret(
        existing.instagram.accountId,
        CREDENTIAL_AADS.igAccountId
      );
    }
    if (existing.instagram.accessToken) {
      existing.instagram.accessToken = encryptSecret(
        existing.instagram.accessToken,
        CREDENTIAL_AADS.igToken
      );
    }
    if (credsBundle.instagram) {
      if (typeof credsBundle.instagram.accountId === "string") {
        existing.instagram.accountId = encryptSecret(
          credsBundle.instagram.accountId,
          CREDENTIAL_AADS.igAccountId
        );
      }
      if (credsBundle.instagram.clearToken) {
        existing.instagram.accessToken = "";
      } else if (
        typeof credsBundle.instagram.accessToken === "string" &&
        credsBundle.instagram.accessToken.trim()
      ) {
        existing.instagram.accessToken = encryptSecret(
          credsBundle.instagram.accessToken,
          CREDENTIAL_AADS.igToken
        );
      }
      existing.markModified("instagram");
    }

    if (existing.youtube.clientId) {
      existing.youtube.clientId = encryptSecret(
        existing.youtube.clientId,
        CREDENTIAL_AADS.ytClientId
      );
    }
    if (existing.youtube.clientSecret) {
      existing.youtube.clientSecret = encryptSecret(
        existing.youtube.clientSecret,
        CREDENTIAL_AADS.ytClientSecret
      );
    }
    if (existing.youtube.refreshToken) {
      existing.youtube.refreshToken = encryptSecret(
        existing.youtube.refreshToken,
        CREDENTIAL_AADS.ytRefreshToken
      );
    }
    if (credsBundle.youtube) {
      if (typeof credsBundle.youtube.clientId === "string" && credsBundle.youtube.clientId.trim()) {
        existing.youtube.clientId = encryptSecret(
          credsBundle.youtube.clientId,
          CREDENTIAL_AADS.ytClientId
        );
      }
      if (credsBundle.youtube.clearClientSecret) {
        existing.youtube.clientSecret = "";
      } else if (
        typeof credsBundle.youtube.clientSecret === "string" &&
        credsBundle.youtube.clientSecret.trim()
      ) {
        existing.youtube.clientSecret = encryptSecret(
          credsBundle.youtube.clientSecret,
          CREDENTIAL_AADS.ytClientSecret
        );
      }
      if (credsBundle.youtube.clearRefreshToken) {
        existing.youtube.refreshToken = "";
      } else if (
        typeof credsBundle.youtube.refreshToken === "string" &&
        credsBundle.youtube.refreshToken.trim()
      ) {
        existing.youtube.refreshToken = encryptSecret(
          credsBundle.youtube.refreshToken,
          CREDENTIAL_AADS.ytRefreshToken
        );
      }
      if (
        credsBundle.youtube.privacyStatus === "public" ||
        credsBundle.youtube.privacyStatus === "unlisted" ||
        credsBundle.youtube.privacyStatus === "private"
      ) {
        existing.youtube.privacyStatus = credsBundle.youtube.privacyStatus;
      }
      if (typeof credsBundle.youtube.categoryId === "string" && credsBundle.youtube.categoryId.trim()) {
        existing.youtube.categoryId = credsBundle.youtube.categoryId.trim();
      }
      existing.markModified("youtube");
    }

    await existing.save();

    const plain = existing.toObject() as unknown as IAccountCollection;
    const statsMap = await buildCollectionStatsMap([plain]);
    return res.json({
      collection: serializeCollection(plain, statsMap.get(String(plain._id))),
    });
  })
);

collectionsRouter.post(
  "/:id/verify",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id || "");
    if (!isValidObjectId(id) && id !== "default") {
      return res.status(404).json({ error: "Account collection not found." });
    }
    const result = await verifyCollectionPlatforms(id);
    return res.json({ verification: result });
  })
);

collectionsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!isMongoConfigured()) {
      return res.status(503).json({ error: "MongoDB is not configured." });
    }
    const id = String(req.params.id || "");
    if (!isValidObjectId(id)) {
      return res.status(404).json({ error: "Account collection not found." });
    }

    await connectToDatabase();
    const total = await AccountCollection.countDocuments({});
    if (total <= 1) {
      return res.status(400).json({
        error: "You must keep at least one account collection.",
      });
    }

    const deleted = await AccountCollection.findByIdAndDelete(id).lean();
    if (!deleted) {
      return res.status(404).json({ error: "Account collection not found." });
    }

    const colPosts = await GeneratedPost.find({ collectionId: id })
      .select("imageUrl videoUrl videoScenes.imageUrl")
      .lean();
    const assetPaths = extractGeneratedAssetPaths(colPosts);

    // Delete all strictly scoped child records for this collection
    await Promise.all([
      GeneratedPost.deleteMany({ collectionId: id }),
      TrackedSource.deleteMany({ collectionId: id }),
      AnalyzedSourcePost.deleteMany({ collectionId: id }),
      BrandVoice.deleteMany({ collectionId: id }),
      AgentRunLog.deleteMany({ collectionId: id }),
      AutomationConfig.deleteMany({
        $or: [{ collectionId: id }, { key: `col:${id}` }],
      }),
    ]);

    await cleanupUnreferencedGeneratedAssets(assetPaths);

    // If the default collection was deleted, promote the oldest remaining one
    if (deleted.isDefault) {
      const nextDefault = await AccountCollection.findOne({}).sort({ createdAt: 1 });
      if (nextDefault) {
        nextDefault.isDefault = true;
        await nextDefault.save();
      }
    }

    const remaining = await listCollectionsWithStats();
    return res.json({ deleted: true, id, collections: remaining });
  })
);
