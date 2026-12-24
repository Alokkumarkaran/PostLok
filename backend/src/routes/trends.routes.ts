import { Router } from "express";
import type { ScopedRequest } from "../middleware/collectionMiddleware";
import {
  fetchIndiaTrends,
  fetchLocalTrends,
  pickTopViralTrendsWithAi,
} from "../services/trendsService";
import { asyncHandler } from "../utils/apiHelpers";

export const trendsRouter = Router();

trendsRouter.get(
  "/local",
  asyncHandler(async (req: ScopedRequest, res) => {
    const area = String(req.query.area || "").trim();
    if (!area) {
      return res.status(400).json({
        error: "Query parameter 'area' is required (e.g., ?area=Bihar&lang=en&window=1d).",
      });
    }

    const rawLang = String(req.query.lang || "en").toLowerCase();
    const lang: "en" | "hi" = rawLang === "hi" ? "hi" : "en";

    const rawWindow = String(req.query.window || "1d").toLowerCase();
    const windowVal: "1h" | "1d" | "7d" =
      rawWindow === "1h" || rawWindow === "7d" ? rawWindow : "1d";

    const topic = String(req.query.topic || "").trim() || undefined;
    const subreddit = String(req.query.subreddit || "").trim() || undefined;
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";

    const payload = await fetchLocalTrends({
      area,
      lang,
      window: windowVal,
      topic,
      subreddit,
      forceRefresh,
    });

    return res.json(payload);
  })
);

trendsRouter.get(
  "/india",
  asyncHandler(async (req: ScopedRequest, res) => {
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const payload = await fetchIndiaTrends(forceRefresh);
    return res.json(payload);
  })
);

trendsRouter.post(
  "/ai-pick",
  asyncHandler(async (req: ScopedRequest, res) => {
    const body = (req.body || {}) as {
      area?: string;
      lang?: "en" | "hi";
      items?: Array<{
        id?: string;
        headline: string;
        source?: string;
        url?: string;
      }>;
    };

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return res.status(400).json({
        error: "Pass up to 15 fetched trend items in body.items to run AI ranking.",
      });
    }

    const result = await pickTopViralTrendsWithAi({
      area: (body.area || "India").trim(),
      lang: body.lang === "hi" ? "hi" : "en",
      items: body.items.slice(0, 15),
    });

    return res.json(result);
  })
);
