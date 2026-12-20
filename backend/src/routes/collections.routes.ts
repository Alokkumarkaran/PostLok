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
import { normalizePublishPlatforms } from "../services/multiPlatformPublisher";
import type {
  ContentLanguage,
  PublishTargetPlatform,
  SocialPlatform,
} from "../shared/constants";
import { asyncHandler } from "../utils/apiHelpers";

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
        pageId: body.facebook?.pageId?.trim() || "",
        pageAccessToken: body.facebook?.pageAccessToken?.trim() || "",
      },
      instagram: {
        accountId: body.instagram?.accountId?.trim() || "",
        accessToken: body.instagram?.accessToken?.trim() || "",
      },
      youtube: {
        clientId: body.youtube?.clientId?.trim() || "",
        clientSecret: body.youtube?.clientSecret?.trim() || "",
        refreshToken: body.youtube?.refreshToken?.trim() || "",
        privacyStatus:
          body.youtube?.privacyStatus === "private" ||
          body.youtube?.privacyStatus === "unlisted"
            ? body.youtube.privacyStatus
            : "public",
        categoryId: body.youtube?.categoryId?.trim() || "22",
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

    if (body.facebook) {
      if (typeof body.facebook.pageId === "string") {
        existing.facebook.pageId = body.facebook.pageId.trim();
      }
      if (body.facebook.clearToken) {
        existing.facebook.pageAccessToken = "";
      } else if (
        typeof body.facebook.pageAccessToken === "string" &&
        body.facebook.pageAccessToken.trim()
      ) {
        existing.facebook.pageAccessToken = body.facebook.pageAccessToken.trim();
      }
      existing.markModified("facebook");
    }

    if (body.instagram) {
      if (typeof body.instagram.accountId === "string") {
        existing.instagram.accountId = body.instagram.accountId.trim();
      }
      if (body.instagram.clearToken) {
        existing.instagram.accessToken = "";
      } else if (
        typeof body.instagram.accessToken === "string" &&
        body.instagram.accessToken.trim()
      ) {
        existing.instagram.accessToken = body.instagram.accessToken.trim();
      }
      existing.markModified("instagram");
    }

    if (body.youtube) {
      if (typeof body.youtube.clientId === "string") {
        existing.youtube.clientId = body.youtube.clientId.trim();
      }
      if (body.youtube.clearClientSecret) {
        existing.youtube.clientSecret = "";
      } else if (
        typeof body.youtube.clientSecret === "string" &&
        body.youtube.clientSecret.trim()
      ) {
        existing.youtube.clientSecret = body.youtube.clientSecret.trim();
      }
      if (body.youtube.clearRefreshToken) {
        existing.youtube.refreshToken = "";
      } else if (
        typeof body.youtube.refreshToken === "string" &&
        body.youtube.refreshToken.trim()
      ) {
        existing.youtube.refreshToken = body.youtube.refreshToken.trim();
      }
      if (
        body.youtube.privacyStatus === "public" ||
        body.youtube.privacyStatus === "unlisted" ||
        body.youtube.privacyStatus === "private"
      ) {
        existing.youtube.privacyStatus = body.youtube.privacyStatus;
      }
      if (typeof body.youtube.categoryId === "string" && body.youtube.categoryId.trim()) {
        existing.youtube.categoryId = body.youtube.categoryId.trim();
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

    // Delete all strictly scoped child records for this collection
    await Promise.all([
      GeneratedPost.deleteMany({ collectionId: id }),
      TrackedSource.deleteMany({ collectionId: id }),
      AnalyzedSourcePost.deleteMany({ collectionId: id }),
      BrandVoice.deleteMany({ collectionId: id }),
      AgentRunLog.deleteMany({ collectionId: id }),
      AutomationConfig.deleteMany({ collectionId: id }),
    ]);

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
