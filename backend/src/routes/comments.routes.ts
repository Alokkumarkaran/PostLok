import { Router } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import {
  CommentAutomationConfig,
  DEFAULT_QUICK_TEMPLATES,
  type CommentAutomationMode,
  type CommentReplyLanguageMode,
  type ICommentKeywordRule,
  type ICommentQuickTemplate,
} from "../models/CommentAutomationConfig";
import { CommentItem } from "../models/CommentItem";
import { resolveCollectionCredentials } from "../services/collectionService";
import {
  analyzeCommentWithGemini,
  deleteCommentOnPlatform,
  getOrCreateCommentConfig,
  likeFacebookComment,
  postReplyToPlatform,
  setCommentHiddenOnPlatform,
  syncAndProcessCollectionComments,
} from "../services/commentReplyService";
import type { PublishTargetPlatform } from "../shared/constants";
import { asyncHandler, sendApiError } from "../utils/apiHelpers";

export const commentsRouter = Router();

async function buildCommentStats(collectionId: string) {
  const [all, avgConfAgg] = await Promise.all([
    CommentItem.aggregate<{ _id: string; count: number }>([
      { $match: { collectionId: (await import("mongoose")).default.Types.ObjectId.createFromHexString(collectionId) } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]).catch(() => []),
    CommentItem.aggregate<{ avg: number }>([
      {
        $match: {
          collectionId: (await import("mongoose")).default.Types.ObjectId.createFromHexString(collectionId),
          aiConfidence: { $gt: 0 },
        },
      },
      { $group: { _id: null, avg: { $avg: "$aiConfidence" } } },
    ]).catch(() => []),
  ]);

  const byStatus = new Map(all.map((r) => [r._id, r.count]));
  const total = all.reduce((s, r) => s + r.count, 0);

  return {
    total,
    pending: byStatus.get("pending") || 0,
    escalated: byStatus.get("escalated") || 0,
    replied: byStatus.get("replied") || 0,
    autoReplied: byStatus.get("auto_replied") || 0,
    hidden: byStatus.get("hidden") || 0,
    skipped: byStatus.get("skipped") || 0,
    failed: byStatus.get("failed") || 0,
    avgConfidence: Math.round(avgConfAgg[0]?.avg || 0),
  };
}

commentsRouter.get(
  "/config",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured() || !req.collectionId || req.collectionId === "default") {
      return res.json({
        dbConfigured: false,
        config: {
          mode: "manual_approve",
          pollIntervalMinutes: 10,
          isSyncing: false,
          lastSyncedAt: null,
          lastSyncSummary: "",
          enabledPlatforms: { facebook: true, instagram: true, youtube: true },
          replyLanguageMode: "match_comment",
          replyTone: "Warm & Friendly",
          customSystemPrompt: "",
          maxReplyLengthChars: 280,
          includeEmojis: true,
          signature: "",
          minConfidenceForAuto: 70,
          autoReplyPositive: true,
          autoReplyQuestions: true,
          autoReplyLeads: true,
          autoReplyComplaints: false,
          autoLikePositive: true,
          autoHideSpam: true,
          autoIgnoreTrolls: true,
          autoHideTrolls: false,
          maxAutoRepliesPerRun: 10,
          maxRepliesPerHour: 40,
          delaySecondsMin: 2,
          delaySecondsMax: 6,
          quietHoursEnabled: false,
          quietHoursStart: "23:00",
          quietHoursEnd: "07:00",
          keywordRules: [],
          quickTemplates: DEFAULT_QUICK_TEMPLATES,
        },
        stats: {
          total: 0,
          pending: 0,
          escalated: 0,
          replied: 0,
          autoReplied: 0,
          hidden: 0,
          skipped: 0,
          failed: 0,
          avgConfidence: 0,
        },
      });
    }

    const [config, stats] = await Promise.all([
      getOrCreateCommentConfig(req.collectionId),
      buildCommentStats(req.collectionId),
    ]);

    return res.json({ dbConfigured: true, config, stats });
  })
);

commentsRouter.patch(
  "/config",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured() || !req.collectionId || req.collectionId === "default") {
      return res.status(503).json({ error: "MONGODB_URI is required." });
    }
    await connectToDatabase();
    const current = await getOrCreateCommentConfig(req.collectionId);
    const body = (req.body || {}) as Record<string, unknown>;

    const patch: Record<string, unknown> = {};
    if (
      body.mode === "off" ||
      body.mode === "manual_approve" ||
      body.mode === "auto"
    ) {
      const mode = body.mode as CommentAutomationMode;
      patch.mode = mode;
      patch.nextSyncAt =
        mode === "off"
          ? null
          : new Date(
              Date.now() +
                Math.max(2, Number(body.pollIntervalMinutes ?? current.pollIntervalMinutes ?? 10)) *
                  60 *
                  1000
            );
    }

    const numFields: Array<[string, number, number]> = [
      ["pollIntervalMinutes", 2, 1440],
      ["maxReplyLengthChars", 60, 800],
      ["minConfidenceForAuto", 40, 98],
      ["maxAutoRepliesPerRun", 1, 50],
      ["maxRepliesPerHour", 5, 200],
      ["delaySecondsMin", 0, 30],
      ["delaySecondsMax", 1, 60],
    ];
    for (const [key, min, max] of numFields) {
      if (typeof body[key] === "number" && Number.isFinite(body[key])) {
        patch[key] = Math.max(min, Math.min(max, Math.round(body[key] as number)));
      }
    }

    const boolFields = [
      "includeEmojis",
      "autoReplyPositive",
      "autoReplyQuestions",
      "autoReplyLeads",
      "autoReplyComplaints",
      "autoLikePositive",
      "autoHideSpam",
      "autoIgnoreTrolls",
      "autoHideTrolls",
      "quietHoursEnabled",
    ];
    for (const key of boolFields) {
      if (typeof body[key] === "boolean") {
        patch[key] = body[key];
      }
    }

    if (
      body.replyLanguageMode === "match_comment" ||
      body.replyLanguageMode === "Hindi" ||
      body.replyLanguageMode === "Hinglish" ||
      body.replyLanguageMode === "English"
    ) {
      patch.replyLanguageMode = body.replyLanguageMode as CommentReplyLanguageMode;
    }

    for (const key of [
      "replyTone",
      "customSystemPrompt",
      "signature",
      "quietHoursStart",
      "quietHoursEnd",
    ]) {
      if (typeof body[key] === "string") {
        patch[key] = (body[key] as string).trim();
      }
    }

    if (body.enabledPlatforms && typeof body.enabledPlatforms === "object") {
      const ep = body.enabledPlatforms as Record<string, unknown>;
      patch.enabledPlatforms = {
        facebook:
          typeof ep.facebook === "boolean"
            ? ep.facebook
            : current.enabledPlatforms.facebook,
        instagram:
          typeof ep.instagram === "boolean"
            ? ep.instagram
            : current.enabledPlatforms.instagram,
        youtube:
          typeof ep.youtube === "boolean"
            ? ep.youtube
            : current.enabledPlatforms.youtube,
      };
    }

    if (Array.isArray(body.keywordRules)) {
      patch.keywordRules = (body.keywordRules as ICommentKeywordRule[])
        .filter((r) => r && r.id && r.name)
        .map((r) => ({
          id: String(r.id),
          name: String(r.name).trim(),
          keywords: Array.isArray(r.keywords)
            ? r.keywords.map((k) => String(k).trim()).filter(Boolean)
            : [],
          matchMode: r.matchMode === "exact" ? "exact" : "contains",
          platforms: Array.isArray(r.platforms) && r.platforms.length > 0
            ? r.platforms.filter(
                (p): p is PublishTargetPlatform =>
                  p === "facebook" || p === "instagram" || p === "youtube"
              )
            : ["facebook", "instagram", "youtube"],
          action:
            r.action === "hide" || r.action === "skip" || r.action === "escalate"
              ? r.action
              : "reply",
          replyTemplate: String(r.replyTemplate || "").trim(),
          enabled: Boolean(r.enabled),
          hitsCount: Number(r.hitsCount || 0),
        }));
    }

    if (Array.isArray(body.quickTemplates)) {
      patch.quickTemplates = (body.quickTemplates as ICommentQuickTemplate[])
        .filter((t) => t && t.id && t.title && t.text)
        .map((t) => ({
          id: String(t.id),
          title: String(t.title).trim(),
          category: String(t.category || "General").trim(),
          text: String(t.text).trim(),
        }));
    }

    const updated = await CommentAutomationConfig.findOneAndUpdate(
      { collectionId: req.collectionId },
      { $set: patch },
      { new: true, upsert: true }
    ).lean();

    const stats = await buildCommentStats(req.collectionId);
    return res.json({ config: updated, stats, saved: true });
  })
);

commentsRouter.get(
  "/",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured() || !req.collectionId || req.collectionId === "default") {
      return res.json({ comments: [], dbConfigured: false });
    }
    await connectToDatabase();

    const query: Record<string, unknown> = { collectionId: req.collectionId };
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const platform = typeof req.query.platform === "string" ? req.query.platform : "";
    const sentiment = typeof req.query.sentiment === "string" ? req.query.sentiment : "";
    const starred = req.query.starred === "true";
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    if (status && status !== "all") {
      query.status = status === "needs_review" ? { $in: ["pending", "escalated", "failed"] } : status;
    }
    if (platform && platform !== "all") query.platform = platform;
    if (sentiment && sentiment !== "all") query.sentiment = sentiment;
    if (starred) query.isStarred = true;
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [
        { text: regex },
        { authorName: regex },
        { postCaptionPreview: regex },
        { aiSuggestedReply: regex },
        { finalReplyText: regex },
      ];
    }

    const comments = await CommentItem.find(query)
      .sort({ commentedAt: -1 })
      .limit(120)
      .lean();

    return res.json({ comments, dbConfigured: true });
  })
);

commentsRouter.post(
  "/sync",
  asyncHandler(async (req: ScopedRequest, res) => {
    if (!isMongoConfigured() || !req.collectionId || req.collectionId === "default") {
      return res.status(503).json({ error: "MONGODB_URI is required to sync comments." });
    }
    const result = await syncAndProcessCollectionComments(req.collectionId, {
      trigger: "manual",
    });
    const stats = await buildCommentStats(req.collectionId);
    return res.json({ ...result, stats });
  })
);

commentsRouter.post(
  "/simulate",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      platform?: PublishTargetPlatform;
      authorName?: string;
      commentText?: string;
      postCaption?: string;
      customInstruction?: string;
    };

    const commentText = (body.commentText || "").trim();
    if (!commentText) {
      return res.status(400).json({ error: "Enter a sample comment to test." });
    }

    const platform: PublishTargetPlatform =
      body.platform === "instagram" || body.platform === "youtube"
        ? body.platform
        : "facebook";

    const cfg =
      isMongoConfigured() && req.collectionId && req.collectionId !== "default"
        ? await getOrCreateCommentConfig(req.collectionId)
        : {
            replyLanguageMode: "match_comment" as const,
            replyTone: "Warm & Friendly",
            customSystemPrompt: "",
            maxReplyLengthChars: 280,
            includeEmojis: true,
            signature: "",
            keywordRules: [],
          };

    const analysis = await analyzeCommentWithGemini({
      collectionId: req.collectionId !== "default" ? req.collectionId : undefined,
      platform,
      authorName: body.authorName?.trim() || "Rahul Kumar",
      commentText,
      postCaption: body.postCaption?.trim() || "",
      config: cfg,
      customInstruction: body.customInstruction,
    });

    return res.json({ analysis });
  })
);

commentsRouter.post(
  "/:id/regenerate",
  asyncHandler(async (req: ScopedRequest, res) => {
    const id = String(req.params.id || "");
    await connectToDatabase();
    const doc = await CommentItem.findOne({
      _id: id,
      collectionId: req.collectionId,
    });
    if (!doc) {
      return res.status(404).json({ error: "Comment not found." });
    }

    const cfg = await getOrCreateCommentConfig(req.collectionId!);
    const body = (req.body || {}) as { instruction?: string; tone?: string };
    const analysis = await analyzeCommentWithGemini({
      collectionId: req.collectionId,
      platform: doc.platform,
      authorName: doc.authorName,
      commentText: doc.text,
      postCaption: doc.postCaptionPreview,
      config: {
        ...cfg,
        replyTone: body.tone?.trim() || cfg.replyTone,
      },
      customInstruction: body.instruction,
      bypassRules: true,
    });

    doc.sentiment = analysis.sentiment;
    doc.intent = analysis.intent;
    doc.priority = analysis.priority;
    doc.languageDetected = analysis.languageDetected;
    doc.aiSuggestedReply = analysis.suggestedReply;
    doc.aiAlternateReplies = analysis.alternateReplies;
    doc.aiSuggestedAction = analysis.suggestedAction;
    doc.aiConfidence = analysis.confidence;
    doc.aiReason = analysis.reason;
    await doc.save();

    return res.json({ comment: doc.toObject() });
  })
);

commentsRouter.post("/:id/reply", async (req: ScopedRequest, res) => {
  try {
    const id = String(req.params.id || "");
    await connectToDatabase();
    const doc = await CommentItem.findOne({
      _id: id,
      collectionId: req.collectionId,
    });
    if (!doc) {
      return res.status(404).json({ error: "Comment not found." });
    }

    const body = (req.body || {}) as { replyText?: string; alsoLike?: boolean };
    const replyText = (body.replyText || doc.aiSuggestedReply || "").trim();
    if (!replyText) {
      return res.status(400).json({ error: "Reply text cannot be empty." });
    }

    const creds = await resolveCollectionCredentials(req.collectionId);

    if (body.alsoLike && doc.platform === "facebook" && !doc.likedByPage) {
      await likeFacebookComment(doc.externalCommentId, creds).catch(() => false);
      doc.likedByPage = true;
    }

    const sent = await postReplyToPlatform({
      platform: doc.platform,
      externalCommentId: doc.externalCommentId,
      replyText,
      creds,
    });

    doc.status = "replied";
    doc.replyModeUsed = "manual";
    doc.finalReplyText = replyText;
    doc.externalReplyId = sent.externalReplyId;
    doc.repliedAt = new Date();
    doc.errorMessage = "";
    await doc.save();

    const stats = await buildCommentStats(req.collectionId!);
    return res.json({ comment: doc.toObject(), stats });
  } catch (err) {
    return sendApiError(res, err, "Failed to post reply");
  }
});

commentsRouter.post("/:id/action", async (req: ScopedRequest, res) => {
  try {
    const id = String(req.params.id || "");
    await connectToDatabase();
    const doc = await CommentItem.findOne({
      _id: id,
      collectionId: req.collectionId,
    });
    if (!doc) {
      return res.status(404).json({ error: "Comment not found." });
    }

    const body = (req.body || {}) as {
      action?:
        | "like"
        | "hide"
        | "unhide"
        | "skip"
        | "escalate"
        | "star"
        | "unstar"
        | "note"
        | "delete_remote";
      note?: string;
    };

    const creds = await resolveCollectionCredentials(req.collectionId);

    switch (body.action) {
      case "like":
        if (doc.platform !== "facebook") {
          return res.status(400).json({
            error: "Comment liking via API is currently supported for Facebook Pages only.",
          });
        }
        await likeFacebookComment(doc.externalCommentId, creds);
        doc.likedByPage = true;
        break;
      case "hide":
        await setCommentHiddenOnPlatform({
          platform: doc.platform,
          externalCommentId: doc.externalCommentId,
          hidden: true,
          creds,
        });
        doc.isHidden = true;
        doc.status = "hidden";
        break;
      case "unhide":
        await setCommentHiddenOnPlatform({
          platform: doc.platform,
          externalCommentId: doc.externalCommentId,
          hidden: false,
          creds,
        });
        doc.isHidden = false;
        if (doc.status === "hidden") doc.status = "pending";
        break;
      case "skip":
        doc.status = "skipped";
        break;
      case "escalate":
        doc.status = "escalated";
        break;
      case "star":
        doc.isStarred = true;
        break;
      case "unstar":
        doc.isStarred = false;
        break;
      case "note":
        doc.internalNote = String(body.note || "").trim();
        break;
      case "delete_remote":
        await deleteCommentOnPlatform({
          platform: doc.platform,
          externalCommentId: doc.externalCommentId,
          creds,
        });
        await CommentItem.deleteOne({ _id: doc._id });
        return res.json({ deleted: true, id: String(doc._id) });
      default:
        return res.status(400).json({ error: "Invalid comment action." });
    }

    await doc.save();
    const stats = await buildCommentStats(req.collectionId!);
    return res.json({ comment: doc.toObject(), stats });
  } catch (err) {
    return sendApiError(res, err, "Comment action failed");
  }
});

commentsRouter.post(
  "/bulk",
  asyncHandler(async (req: ScopedRequest, res) => {
    await connectToDatabase();
    const body = (req.body || {}) as {
      ids?: string[];
      action?: "approve_reply" | "skip" | "hide";
    };
    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean).slice(0, 30) : [];
    if (ids.length === 0 || !body.action) {
      return res.status(400).json({ error: "Select comments and an action." });
    }

    const creds = await resolveCollectionCredentials(req.collectionId);
    let okCount = 0;
    let failCount = 0;

    for (const id of ids) {
      const doc = await CommentItem.findOne({
        _id: id,
        collectionId: req.collectionId,
      });
      if (!doc) continue;

      try {
        if (body.action === "skip") {
          doc.status = "skipped";
          await doc.save();
          okCount += 1;
        } else if (body.action === "hide") {
          await setCommentHiddenOnPlatform({
            platform: doc.platform,
            externalCommentId: doc.externalCommentId,
            hidden: true,
            creds,
          });
          doc.isHidden = true;
          doc.status = "hidden";
          await doc.save();
          okCount += 1;
        } else if (body.action === "approve_reply") {
          const text = (doc.aiSuggestedReply || "").trim();
          if (!text) {
            failCount += 1;
            continue;
          }
          const sent = await postReplyToPlatform({
            platform: doc.platform,
            externalCommentId: doc.externalCommentId,
            replyText: text,
            creds,
          });
          doc.status = "replied";
          doc.replyModeUsed = "manual";
          doc.finalReplyText = text;
          doc.externalReplyId = sent.externalReplyId;
          doc.repliedAt = new Date();
          doc.errorMessage = "";
          await doc.save();
          okCount += 1;
        }
      } catch (err) {
        doc.status = "failed";
        doc.errorMessage = err instanceof Error ? err.message : "Bulk action failed";
        await doc.save();
        failCount += 1;
      }
    }

    const stats = await buildCommentStats(req.collectionId!);
    return res.json({ okCount, failCount, stats });
  })
);
