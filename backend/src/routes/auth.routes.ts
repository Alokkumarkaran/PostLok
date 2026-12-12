import { Router, type Request } from "express";
import { connectToDatabase, isMongoConfigured } from "../db/mongodb";
import { User } from "../models/User";
import {
  requireAuth,
  resolveRequestUser,
  type AuthenticatedRequest,
} from "../middleware/authMiddleware";
import {
  clearSessionCookie,
  hashPassword,
  setSessionCookie,
  signAuthToken,
  toAuthUserDto,
  verifyPassword,
} from "../services/authService";
import { asyncHandler } from "../utils/apiHelpers";

export const authRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// In-memory rate limiter for auth endpoints (brute-force protection)
const authRateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 15;

function getClientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.ip || "unknown";
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = authRateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    authRateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_MAX_ATTEMPTS) {
    return false;
  }
  bucket.count += 1;
  return true;
}

authRouter.get(
  "/status",
  asyncHandler(async (_req, res) => {
    if (!isMongoConfigured()) {
      return res.json({
        dbConfigured: false,
        hasUsers: false,
        allowRegistration: false,
      });
    }
    await connectToDatabase();
    const userCount = await User.countDocuments();
    return res.json({
      dbConfigured: true,
      hasUsers: userCount > 0,
      allowRegistration: true,
    });
  })
);

authRouter.get(
  "/session",
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = await resolveRequestUser(req);
    if (!user) {
      return res.status(401).json({ authenticated: false, user: null });
    }
    return res.json({ authenticated: true, user });
  })
);

authRouter.post(
  "/register",
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`reg:${ip}`)) {
      return res.status(429).json({
        error: "Too many sign-up attempts. Please wait 15 minutes and try again.",
      });
    }

    if (!isMongoConfigured()) {
      return res.status(503).json({
        error: "MONGODB_URI is required on the backend server for authentication.",
      });
    }

    const body = (req.body || {}) as {
      name?: string;
      email?: string;
      password?: string;
    };

    const name = (body.name || "").trim();
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";

    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({
        error: "Please enter your full name (2 to 60 characters).",
      });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({
        error: "Please enter a valid email address.",
      });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        error: "Password must be at least 8 characters long.",
      });
    }

    await connectToDatabase();

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      return res.status(409).json({
        error: "An account with this email already exists. Please sign in.",
      });
    }

    const totalUsers = await User.countDocuments();
    const role: "admin" | "creator" = totalUsers === 0 ? "admin" : "creator";
    const passwordHash = hashPassword(password);

    const created = await User.create({
      name,
      email,
      passwordHash,
      role,
      lastLoginAt: new Date(),
    });

    const userDto = toAuthUserDto(created);
    const token = signAuthToken({
      id: userDto.id,
      email: userDto.email,
      name: userDto.name,
      role: userDto.role,
    });

    setSessionCookie(req, res, token);

    return res.status(201).json({
      user: userDto,
      token,
    });
  })
);

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`login:${ip}`)) {
      return res.status(429).json({
        error: "Too many login attempts. Please wait 15 minutes and try again.",
      });
    }

    if (!isMongoConfigured()) {
      return res.status(503).json({
        error: "MONGODB_URI is required on the backend server for authentication.",
      });
    }

    const body = (req.body || {}) as {
      email?: string;
      password?: string;
    };

    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";

    if (!EMAIL_RE.test(email) || !password) {
      return res.status(400).json({
        error: "Please enter both email and password.",
      });
    }

    await connectToDatabase();

    const user = await User.findOne({ email });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({
        error: "Invalid email or password.",
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const userDto = toAuthUserDto(user);
    const token = signAuthToken({
      id: userDto.id,
      email: userDto.email,
      name: userDto.name,
      role: userDto.role,
    });

    setSessionCookie(req, res, token);

    return res.json({
      user: userDto,
      token,
    });
  })
);

authRouter.post("/logout", (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

authRouter.patch(
  "/password",
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const body = (req.body || {}) as {
      currentPassword?: string;
      newPassword?: string;
    };

    if (!body.currentPassword || !body.newPassword) {
      return res.status(400).json({
        error: "Current password and new password are required.",
      });
    }
    if (body.newPassword.length < 8) {
      return res.status(400).json({
        error: "New password must be at least 8 characters long.",
      });
    }

    await connectToDatabase();
    const userDoc = await User.findById(authUser.id);
    if (!userDoc || !verifyPassword(body.currentPassword, userDoc.passwordHash)) {
      return res.status(401).json({
        error: "Current password is incorrect.",
      });
    }

    userDoc.passwordHash = hashPassword(body.newPassword);
    await userDoc.save();

    return res.json({ ok: true, message: "Password updated successfully." });
  })
);
