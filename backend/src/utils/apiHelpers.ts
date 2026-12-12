import type { NextFunction, Request, Response } from "express";
import { GeminiNotConfiguredError } from "../ai/genai";
import { DatabaseNotConfiguredError } from "../db/mongodb";

export function sendApiError(
  res: Response,
  err: unknown,
  fallbackMessage = "Request failed"
) {
  if (err instanceof DatabaseNotConfiguredError) {
    return res
      .status(503)
      .json({ error: err.message, code: "DB_NOT_CONFIGURED" });
  }
  if (err instanceof GeminiNotConfiguredError) {
    return res
      .status(503)
      .json({ error: err.message, code: "GEMINI_NOT_CONFIGURED" });
  }
  if (
    err instanceof Error &&
    (err.name === "CastError" || err.name === "ValidationError")
  ) {
    return res.status(400).json({ error: err.message });
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  return res.status(500).json({ error: message });
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch((err) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      sendApiError(res, err);
    });
  };
}
