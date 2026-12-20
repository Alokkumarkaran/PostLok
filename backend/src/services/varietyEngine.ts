import { STRUCTURAL_FRAMEWORKS } from "../shared/constants";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { GeneratedPost } from "../models/GeneratedPost";

export interface RecentPostGuardItem {
  hookLine: string;
  frameworkUsed: string;
  openingPattern: string;
}

/**
 * MongoDB History Guard:
 * Queries the last 15 GeneratedPost records from MongoDB Atlas so the AI never
 * repeats hooks, opening phrases, or structural frameworks back-to-back.
 */
export async function fetchRecentPostHistory(
  limit = 15,
  collectionId?: string | null
): Promise<RecentPostGuardItem[]> {
  if (!isMongoConfigured()) {
    return [];
  }

  try {
    await connectToDatabase();
    const filter =
      collectionId && collectionId !== "default" ? { collectionId } : {};
    const docs = await GeneratedPost.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .select("hookLine frameworkUsed openingPattern")
      .lean();

    return docs.map((d) => ({
      hookLine: d.hookLine || "",
      frameworkUsed: d.frameworkUsed || "",
      openingPattern: d.openingPattern || "",
    }));
  } catch {
    return [];
  }
}

export function pickFramework(
  requestedFramework: string,
  recentHistory: RecentPostGuardItem[]
): (typeof STRUCTURAL_FRAMEWORKS)[number] {
  if (requestedFramework && requestedFramework !== "Auto-Rotate") {
    const exact = STRUCTURAL_FRAMEWORKS.find(
      (f) => f.name === requestedFramework || f.id === requestedFramework
    );
    if (exact) return exact;
  }

  const recentNames = recentHistory.slice(0, 6).map((r) => r.frameworkUsed);
  const unusedRecently = STRUCTURAL_FRAMEWORKS.filter(
    (f) => !recentNames.includes(f.name)
  );

  if (unusedRecently.length > 0) {
    return unusedRecently[Math.floor(Math.random() * unusedRecently.length)];
  }

  // All 8 used in last 6+ posts; pick the least recently used
  const lastUsedName = recentNames[0];
  const candidates = STRUCTURAL_FRAMEWORKS.filter((f) => f.name !== lastUsedName);
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function buildHistoryGuardPromptBlock(
  recentHistory: RecentPostGuardItem[]
): string {
  if (recentHistory.length === 0) {
    return "No prior history; start fresh.";
  }

  const lines = recentHistory.slice(0, 8).map((item, idx) => {
    const cleanHook = (item.hookLine || "").replace(/\s+/g, " ").slice(0, 72);
    return `${idx + 1}. [${item.frameworkUsed}] ${cleanHook}`;
  });

  return [
    "DO NOT REPEAT RECENT HOOKS/STRUCTURES:",
    ...lines,
  ].join("\n");
}
