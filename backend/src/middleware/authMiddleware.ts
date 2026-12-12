import type { NextFunction, Request, Response } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { User } from "../models/User";
import {
  computeAvatarInitials,
  extractAuthTokenFromRequest,
  verifyAuthToken,
} from "../services/authService";
import type { AuthUserDTO } from "../shared/types";

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUserDTO;
}

export async function resolveRequestUser(
  req: AuthenticatedRequest
): Promise<AuthUserDTO | null> {
  if (req.authUser) return req.authUser;

  const token = extractAuthTokenFromRequest(req);
  if (!token) return null;

  const payload = verifyAuthToken(token);
  if (!payload) return null;

  if (isMongoConfigured()) {
    try {
      await connectToDatabase();
      const doc = await User.findById(payload.sub)
        .select("_id name email role lastLoginAt")
        .lean();
      if (!doc) return null;

      const user: AuthUserDTO = {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        role: doc.role,
        avatarInitials: computeAvatarInitials(doc.name),
        lastLoginAt: doc.lastLoginAt ? doc.lastLoginAt.toISOString() : undefined,
      };
      req.authUser = user;
      return user;
    } catch {
      return null;
    }
  }

  const fallbackUser: AuthUserDTO = {
    id: payload.sub,
    name: payload.name,
    email: payload.email,
    role: payload.role,
    avatarInitials: computeAvatarInitials(payload.name),
  };
  req.authUser = fallbackUser;
  return fallbackUser;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await resolveRequestUser(req);
  if (!user) {
    res.status(401).json({
      error: "Authentication required. Please sign in to continue.",
    });
    return;
  }
  next();
}
