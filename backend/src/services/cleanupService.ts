import fs from "node:fs/promises";
import mongoose from "mongoose";
import { resolvePublicFilePath } from "../config/paths";
import { AnalyzedSourcePost } from "../models/AnalyzedSourcePost";
import { GeneratedPost } from "../models/GeneratedPost";
import { TrackedSource } from "../models/TrackedSource";

type ScopeFilter = Record<string, unknown>;

interface MediaBearingPost {
  _id: unknown;
  sourcePostId?: unknown;
  imageUrl?: string;
  videoUrl?: string;
  videoScenes?: Array<{ imageUrl?: string }>;
}

/**
 * Collects unique local `/generated/...` asset paths referenced by one or more posts.
 */
export function extractGeneratedAssetPaths(posts: MediaBearingPost[]): string[] {
  const urls = new Set<string>();
  for (const post of posts) {
    if (typeof post.imageUrl === "string" && post.imageUrl.startsWith("/generated/")) {
      urls.add(post.imageUrl);
    }
    if (typeof post.videoUrl === "string" && post.videoUrl.startsWith("/generated/")) {
      urls.add(post.videoUrl);
    }
    if (Array.isArray(post.videoScenes)) {
      for (const scene of post.videoScenes) {
        if (
          typeof scene?.imageUrl === "string" &&
          scene.imageUrl.startsWith("/generated/")
        ) {
          urls.add(scene.imageUrl);
        }
      }
    }
  }
  return Array.from(urls);
}

/**
 * Deletes local `/generated/...` files on disk only when no remaining GeneratedPost
 * in MongoDB references them.
 */
export async function cleanupUnreferencedGeneratedAssets(
  candidateUrls: string[]
): Promise<number> {
  const uniqueUrls = Array.from(
    new Set(candidateUrls.filter((u) => typeof u === "string" && u.startsWith("/generated/")))
  );
  if (uniqueUrls.length === 0) return 0;

  const stillReferencedDocs = await GeneratedPost.find({
    $or: [
      { imageUrl: { $in: uniqueUrls } },
      { videoUrl: { $in: uniqueUrls } },
      { "videoScenes.imageUrl": { $in: uniqueUrls } },
    ],
  })
    .select("imageUrl videoUrl videoScenes.imageUrl")
    .lean();

  const stillInUse = new Set(extractGeneratedAssetPaths(stillReferencedDocs));
  let removedFiles = 0;

  for (const url of uniqueUrls) {
    if (stillInUse.has(url)) continue;
    try {
      const absPath = resolvePublicFilePath(url);
      await fs.unlink(absPath);
      removedFiles += 1;
    } catch {
      // Ignore if file already missing or invalid
    }
  }

  return removedFiles;
}

/**
 * Deletes GeneratedPost records matching `filter` within `scope`, repairs or resets
 * any AnalyzedSourcePost links pointing to them, and removes unreferenced local media.
 */
export async function deleteGeneratedPostsAndRelations(
  filter: Record<string, unknown>,
  scope: ScopeFilter
): Promise<{
  deletedCount: number;
  deletedIds: string[];
  removedFilesCount: number;
}> {
  const docs = await GeneratedPost.find({ ...filter, ...scope })
    .select("_id sourcePostId imageUrl videoUrl videoScenes.imageUrl")
    .lean();

  if (docs.length === 0) {
    return { deletedCount: 0, deletedIds: [], removedFilesCount: 0 };
  }

  const deletedObjectIds = docs.map((d) => d._id);
  const deletedIds = deletedObjectIds.map((id) => String(id));
  const candidateAssets = extractGeneratedAssetPaths(docs);

  const sourcePostIds = Array.from(
    new Set(
      docs
        .map((d) => (d.sourcePostId ? String(d.sourcePostId) : ""))
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  ).map((id) => new mongoose.Types.ObjectId(id));

  const delRes = await GeneratedPost.deleteMany({
    _id: { $in: deletedObjectIds },
    ...scope,
  });

  // Unlink or re-point any AnalyzedSourcePost that pointed to the deleted GeneratedPost(s)
  const affectedAnalyzed = await AnalyzedSourcePost.find({
    ...scope,
    $or: [
      { generatedPostId: { $in: deletedObjectIds } },
      ...(sourcePostIds.length > 0 ? [{ _id: { $in: sourcePostIds } }] : []),
    ],
  })
    .select("_id generatedPostId")
    .lean();

  for (const analyzed of affectedAnalyzed) {
    const replacement = await GeneratedPost.findOne({
      ...scope,
      sourcePostId: analyzed._id,
    })
      .sort({ createdAt: -1 })
      .select("_id")
      .lean();

    if (replacement) {
      await AnalyzedSourcePost.updateOne(
        { _id: analyzed._id },
        { $set: { generatedPostId: replacement._id, pipelineStatus: "rewritten" } }
      );
    } else if (
      analyzed.generatedPostId &&
      deletedIds.includes(String(analyzed.generatedPostId))
    ) {
      await AnalyzedSourcePost.updateOne(
        { _id: analyzed._id },
        { $set: { generatedPostId: null, pipelineStatus: "analyzed" } }
      );
    }
  }

  const removedFilesCount = await cleanupUnreferencedGeneratedAssets(candidateAssets);

  return {
    deletedCount: delRes.deletedCount ?? docs.length,
    deletedIds,
    removedFilesCount,
  };
}

/**
 * Deletes AnalyzedSourcePost records matching `filter` within `scope` AND cascades
 * deletion to any GeneratedPost records created from them (plus their local media).
 */
export async function deleteAnalyzedPostsAndRelations(
  filter: Record<string, unknown>,
  scope: ScopeFilter
): Promise<{
  deletedAnalyzedCount: number;
  deletedGeneratedCount: number;
  removedFilesCount: number;
}> {
  const analyzedDocs = await AnalyzedSourcePost.find({ ...filter, ...scope })
    .select("_id generatedPostId")
    .lean();

  if (analyzedDocs.length === 0) {
    return {
      deletedAnalyzedCount: 0,
      deletedGeneratedCount: 0,
      removedFilesCount: 0,
    };
  }

  const analyzedObjectIds = analyzedDocs.map((d) => d._id);
  const linkedGeneratedIds = analyzedDocs
    .map((d) => d.generatedPostId)
    .filter((id): id is mongoose.Types.ObjectId => Boolean(id));

  const delAnalyzed = await AnalyzedSourcePost.deleteMany({
    _id: { $in: analyzedObjectIds },
    ...scope,
  });

  const genResult = await deleteGeneratedPostsAndRelations(
    {
      $or: [
        { sourcePostId: { $in: analyzedObjectIds } },
        ...(linkedGeneratedIds.length > 0
          ? [{ _id: { $in: linkedGeneratedIds } }]
          : []),
      ],
    },
    scope
  );

  return {
    deletedAnalyzedCount: delAnalyzed.deletedCount ?? analyzedDocs.length,
    deletedGeneratedCount: genResult.deletedCount,
    removedFilesCount: genResult.removedFilesCount,
  };
}

/**
 * Deletes a TrackedSource and cascades deletion to ALL of its AnalyzedSourcePost
 * records and any GeneratedPost records + local media created from them.
 */
export async function deleteTrackedSourceAndRelations(
  sourceId: string,
  scope: ScopeFilter
): Promise<{
  deleted: boolean;
  deletedAnalyzedCount: number;
  deletedGeneratedCount: number;
  removedFilesCount: number;
}> {
  const deletedSource = await TrackedSource.findOneAndDelete({
    _id: sourceId,
    ...scope,
  }).lean();

  if (!deletedSource) {
    return {
      deleted: false,
      deletedAnalyzedCount: 0,
      deletedGeneratedCount: 0,
      removedFilesCount: 0,
    };
  }

  const cascade = await deleteAnalyzedPostsAndRelations(
    { sourceId: deletedSource._id },
    scope
  );

  return {
    deleted: true,
    deletedAnalyzedCount: cascade.deletedAnalyzedCount,
    deletedGeneratedCount: cascade.deletedGeneratedCount,
    removedFilesCount: cascade.removedFilesCount,
  };
}
