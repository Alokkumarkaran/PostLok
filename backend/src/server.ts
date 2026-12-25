import fsSync from "node:fs";
import path from "node:path";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import mongoose from "mongoose";
import { getGeneratedDir, resolveBackendRoot } from "./config/paths";
import { attachCollection } from "./middleware/collectionMiddleware";
import { requireAuth } from "./middleware/authMiddleware";
import { agentRouter } from "./routes/agent.routes";
import { analyticsRouter } from "./routes/analytics.routes";
import { authRouter } from "./routes/auth.routes";
import { collectionsRouter } from "./routes/collections.routes";
import { commentsRouter } from "./routes/comments.routes";
import { cronRouter } from "./routes/cron.routes";
import { healthRouter } from "./routes/health.routes";
import { studioRouter } from "./routes/studio.routes";
import { trendsRouter } from "./routes/trends.routes";
import { uploadRouter } from "./routes/upload.routes";
import { vaultRouter } from "./routes/vault.routes";
import { voicesRouter } from "./routes/voices.routes";
import {
  ensureSchedulerRunning,
  stopScheduler,
} from "./services/automationScheduler";
import {
  ensureCommentSchedulerRunning,
  stopCommentScheduler,
} from "./services/commentReplyService";
import { sendApiError } from "./utils/apiHelpers";

const backendRoot = resolveBackendRoot();

// Load backend/.env first, falling back cleanly to .env.local if present
const envCandidates = [
  path.join(backendRoot, ".env"),
  path.join(backendRoot, ".env.local"),
];
for (const envPath of envCandidates) {
  if (fsSync.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

const app = express();
app.set("trust proxy", 1);
const port = Number(process.env.PORT || 4000);

const allowedOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes("*")) {
        callback(null, true);
        return;
      }
      const clean = origin.replace(/\/+$/, "");
      if (allowedOrigins.includes(clean)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "x-cron-secret", "x-collection-id"],
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  })
);

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// Serve generated Cloudflare visuals & FFmpeg 9:16 MP4 Reels cross-origin with range seeking
const generatedDir = getGeneratedDir();
fsSync.mkdirSync(generatedDir, { recursive: true });
app.use(
  "/generated",
  express.static(generatedDir, {
    acceptRanges: true,
    setHeaders(res) {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Access-Control-Allow-Origin", "*");
    },
  })
);

app.get("/", (_req, res) => {
  res.json({
    service: "postlok-backend",
    status: "ok",
    healthUrl: "/api/health",
  });
});

app.use("/api/auth", authRouter);
app.use("/api/health", healthRouter);
app.use("/api/collections", requireAuth, collectionsRouter);
app.use("/api/studio", requireAuth, attachCollection, studioRouter);
app.use("/api/upload", requireAuth, attachCollection, uploadRouter);
app.use("/api/agent", requireAuth, attachCollection, agentRouter);
app.use("/api/comments", requireAuth, attachCollection, commentsRouter);
app.use("/api/vault", requireAuth, attachCollection, vaultRouter);
app.use("/api/voices", requireAuth, attachCollection, voicesRouter);
app.use("/api/analytics", requireAuth, attachCollection, analyticsRouter);
app.use("/api/trends", requireAuth, attachCollection, trendsRouter);
app.use("/api/cron", cronRouter);

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    void _next;
    sendApiError(res, err, "Unhandled backend error");
  }
);

const host = process.env.HOST?.trim() || "0.0.0.0";
const server = app.listen(port, host, () => {
  console.log(`[PostLok Backend] Listening on http://localhost:${port} (bound to ${host})`);
  ensureSchedulerRunning();
  ensureCommentSchedulerRunning();
});

let shuttingDown = false;
function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[PostLok Backend] ${signal} received; shutting down cleanly...`);
  stopScheduler();
  stopCommentScheduler();
  server.close(() => {
    void mongoose.connection
      .close()
      .catch(() => {})
      .finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
