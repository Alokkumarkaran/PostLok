import { Router } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import { AgentRunLog } from "../models/AgentRunLog";
import { AnalyzedSourcePost } from "../models/AnalyzedSourcePost";
import { GeneratedPost } from "../models/GeneratedPost";
import { TrackedSource } from "../models/TrackedSource";
import { asyncHandler } from "../utils/apiHelpers";

export const analyticsRouter = Router();

analyticsRouter.get(
  "/",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured()) {
      return res.json({
        dbConfigured: false,
        summary: {
          totalGenerated: 0,
          manualCount: 0,
          agentCount: 0,
          publishedCount: 0,
          scheduledCount: 0,
          readyCount: 0,
          avgHookScore: 0,
          avgHumanScore: 0,
          avgDwellSeconds: 0,
          totalAnalyzedSources: 0,
          totalFetchedPosts: 0,
          noiseBlocked: 0,
          agentRunsCount: 0,
        },
        recentPerformance: [],
        byLanguage: [],
        byFramework: [],
        byPlatform: [],
        bySourcePlatform: [],
        topPosts: [],
      });
    }

    await connectToDatabase();
    const scope = req.collectionId ? { collectionId: req.collectionId } : {};

    const [generatedPosts, analyzedPosts, sources, runLogs] = await Promise.all([
      GeneratedPost.find(scope).sort({ createdAt: -1 }).limit(120).lean(),
      AnalyzedSourcePost.find(scope).sort({ createdAt: -1 }).limit(150).lean(),
      TrackedSource.find(scope).lean(),
      AgentRunLog.find(scope).sort({ startedAt: -1 }).limit(30).lean(),
    ]);

    const totalGenerated = generatedPosts.length;
    const manualCount = generatedPosts.filter((p) => p.origin === "manual").length;
    const agentCount = generatedPosts.filter((p) => p.origin === "agent").length;
    const publishedCount = generatedPosts.filter((p) => p.status === "posted").length;
    const scheduledCount = generatedPosts.filter(
      (p) => p.status === "scheduled"
    ).length;
    const readyCount = generatedPosts.filter((p) => p.status === "ready").length;

    const avgHookScore = totalGenerated
      ? Math.round(
          generatedPosts.reduce(
            (s, p) => s + (p.analytics?.hookScore ?? 0),
            0
          ) / totalGenerated
        )
      : 0;
    const avgHumanScore = totalGenerated
      ? Math.round(
          generatedPosts.reduce(
            (s, p) => s + (p.analytics?.humanFeelScore ?? 0),
            0
          ) / totalGenerated
        )
      : 0;
    const avgDwellSeconds = totalGenerated
      ? Math.round(
          generatedPosts.reduce(
            (s, p) => s + (p.analytics?.estimatedDwellSeconds ?? 0),
            0
          ) / totalGenerated
        )
      : 0;

    const noiseBlocked = analyzedPosts.filter(
      (a) => a.pipelineStatus === "skipped_noise" || a.agentAnalysis?.isNoiseOrAd
    ).length;

    const recentPerformance = generatedPosts
      .slice(0, 12)
      .reverse()
      .map((p, idx) => ({
        id: String(p._id),
        label: `#${idx + 1}`,
        hookPreview: (p.hookLine || "").slice(0, 42),
        hookScore: p.analytics?.hookScore ?? 0,
        humanScore: p.analytics?.humanFeelScore ?? 0,
        dwellSeconds: p.analytics?.estimatedDwellSeconds ?? 0,
        origin: p.origin,
        status: p.status,
        language: p.language,
      }));

    const countBy = (arr: string[]) => {
      const map = new Map<string, number>();
      for (const key of arr) {
        const k = key || "Unknown";
        map.set(k, (map.get(k) || 0) + 1);
      }
      return Array.from(map.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);
    };

    const byLanguage = countBy(generatedPosts.map((p) => p.language || "English"));
    const byFramework = countBy(
      generatedPosts.map((p) => p.frameworkUsed || "Custom")
    ).slice(0, 6);
    const byPlatform = countBy(generatedPosts.map((p) => p.platform || "facebook"));
    const bySourcePlatform = countBy(
      analyzedPosts.map((a) => a.platform || "facebook")
    );

    const topPosts = [...generatedPosts]
      .sort(
        (a, b) =>
          (b.analytics?.hookScore ?? 0) +
          (b.analytics?.humanFeelScore ?? 0) -
          ((a.analytics?.hookScore ?? 0) + (a.analytics?.humanFeelScore ?? 0))
      )
      .slice(0, 6)
      .map((p) => ({
        _id: String(p._id),
        hookLine: p.hookLine,
        platform: p.platform,
        language: p.language,
        frameworkUsed: p.frameworkUsed,
        status: p.status,
        origin: p.origin,
        hookScore: p.analytics?.hookScore ?? 0,
        humanFeelScore: p.analytics?.humanFeelScore ?? 0,
        estimatedDwellSeconds: p.analytics?.estimatedDwellSeconds ?? 0,
        createdAt: p.createdAt,
      }));

    return res.json({
      dbConfigured: true,
      summary: {
        totalGenerated,
        manualCount,
        agentCount,
        publishedCount,
        scheduledCount,
        readyCount,
        avgHookScore,
        avgHumanScore,
        avgDwellSeconds,
        totalAnalyzedSources: sources.length,
        totalFetchedPosts: analyzedPosts.length,
        noiseBlocked,
        agentRunsCount: runLogs.length,
      },
      recentPerformance,
      byLanguage,
      byFramework,
      byPlatform,
      bySourcePlatform,
      topPosts,
    });
  })
);
