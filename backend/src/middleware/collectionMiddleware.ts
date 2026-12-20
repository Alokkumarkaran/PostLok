import type { NextFunction, Request, Response } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { AccountCollection } from "../models/AccountCollection";
import {
  ensureDefaultCollection,
  isValidObjectId,
} from "../services/collectionService";

export interface ScopedRequest extends Request {
  collectionId?: string;
  isDefaultCollection?: boolean;
}

export function extractRequestedCollectionId(req: Request): string {
  const headerVal = req.headers["x-collection-id"];
  if (typeof headerVal === "string" && headerVal.trim()) {
    return headerVal.trim();
  }
  const queryVal = req.query.collectionId;
  if (typeof queryVal === "string" && queryVal.trim()) {
    return queryVal.trim();
  }
  return "";
}

/**
 * Resolves the active AccountCollection for the incoming request so all DB reads,
 * writes, AI history guards, and social publishing stay strictly isolated.
 */
export async function attachCollection(
  req: ScopedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!isMongoConfigured()) {
    req.collectionId = "default";
    req.isDefaultCollection = true;
    next();
    return;
  }

  try {
    await connectToDatabase();
    const requested = extractRequestedCollectionId(req);

    if (requested && requested !== "default") {
      if (!isValidObjectId(requested)) {
        res.status(404).json({
          error: "Selected account collection was not found.",
          code: "COLLECTION_NOT_FOUND",
        });
        return;
      }

      const found = await AccountCollection.findById(requested)
        .select("_id isDefault")
        .lean();

      if (!found) {
        res.status(404).json({
          error: "Selected account collection no longer exists.",
          code: "COLLECTION_NOT_FOUND",
        });
        return;
      }

      req.collectionId = String(found._id);
      req.isDefaultCollection = Boolean(found.isDefault);
      next();
      return;
    }

    const def = await ensureDefaultCollection();
    req.collectionId = String(def._id);
    req.isDefaultCollection = true;
    next();
  } catch (err) {
    next(err);
  }
}
