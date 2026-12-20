import fs from "node:fs/promises";
import path from "node:path";
import { resolvePublicFilePath } from "../config/paths";

const GRAPH_API_VERSION = "v26.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

export class FacebookPublishError extends Error {
  statusCode: number;
  metaCode?: number;

  constructor(message: string, statusCode = 400, metaCode?: number) {
    super(message);
    this.name = "FacebookPublishError";
    this.statusCode = statusCode;
    this.metaCode = metaCode;
  }
}

export interface FacebookCredentials {
  pageId?: string;
  pageAccessToken?: string;
}

export interface FacebookPublishParams {
  message: string;
  imageUrl?: string;
  scheduledFor?: Date | null;
  credentials?: FacebookCredentials;
}

export interface FacebookPublishResult {
  platformPostId: string;
  status: "posted" | "scheduled";
  scheduledFor?: Date | null;
}

export interface FacebookDiagnosticResult {
  ok: boolean;
  tokenType: "page" | "user" | "unknown";
  pageId: string;
  pageName?: string;
  grantedPermissions: string[];
  missingPermissions: string[];
  pageTasks: string[];
  message: string;
}

export function isFacebookConfigured(creds?: FacebookCredentials): {
  configured: boolean;
  pageIdPresent: boolean;
  tokenPresent: boolean;
} {
  const pageId = creds ? creds.pageId?.trim() : process.env.FACEBOOK_PAGE_ID?.trim();
  const token = creds
    ? creds.pageAccessToken?.trim()
    : process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();
  return {
    configured: Boolean(pageId && token),
    pageIdPresent: Boolean(pageId),
    tokenPresent: Boolean(token),
  };
}

interface GraphError {
  message?: string;
  code?: number;
  error_subcode?: number;
}

interface MeResponse {
  id?: string;
  name?: string;
  error?: GraphError;
}

interface AccountEntry {
  id: string;
  name?: string;
  access_token?: string;
  tasks?: string[];
}

interface PermissionEntry {
  permission: string;
  status: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  return (await res.json()) as T;
}

/**
 * Resolves a valid Page Access Token and checks common Meta (#200) causes:
 * 1. If the user pasted a User Access Token, exchanges it via /me/accounts for the target Page's access_token.
 * 2. Inspects granted permissions and Page admin tasks to surface exact actionable fixes.
 */
export async function resolvePageTokenAndDiagnose(
  pageId: string,
  rawToken: string
): Promise<{
  effectiveToken: string;
  diagnostic: FacebookDiagnosticResult;
}> {
  const meUrl = `${GRAPH_BASE}/me?fields=id,name&access_token=${encodeURIComponent(rawToken)}`;
  const me = await fetchJson<MeResponse>(meUrl);

  if (me.error) {
    throw new FacebookPublishError(
      `Meta token error (${me.error.code ?? "auth"}): ${me.error.message || "Invalid or expired token."}`,
      401,
      me.error.code
    );
  }

  // Case 1: Already a Page Access Token for the target Page
  if (me.id === pageId) {
    return {
      effectiveToken: rawToken,
      diagnostic: {
        ok: true,
        tokenType: "page",
        pageId,
        pageName: me.name,
        grantedPermissions: [],
        missingPermissions: [],
        pageTasks: [],
        message: `Page Access Token verified for "${me.name || pageId}".`,
      },
    };
  }

  // Case 2: Likely a User Access Token (or mismatched Page Token) — check permissions & try exchanging via /me/accounts
  const [permsData, accountsData] = await Promise.all([
    fetchJson<{ data?: PermissionEntry[]; error?: GraphError }>(
      `${GRAPH_BASE}/me/permissions?access_token=${encodeURIComponent(rawToken)}`
    ),
    fetchJson<{ data?: AccountEntry[]; error?: GraphError }>(
      `${GRAPH_BASE}/me/accounts?fields=id,name,access_token,tasks&access_token=${encodeURIComponent(rawToken)}`
    ),
  ]);

  if (accountsData.error?.code === 100) {
    throw new FacebookPublishError(
      `Token/Page mismatch: FACEBOOK_PAGE_ACCESS_TOKEN belongs to Page "${me.name || me.id}" (${me.id}), but FACEBOOK_PAGE_ID is set to "${pageId}".`,
      400
    );
  }

  const granted = (permsData.data || [])
    .filter((p) => p.status === "granted")
    .map((p) => p.permission);

  const requiredPerms = [
    "pages_show_list",
    "pages_read_engagement",
    "pages_manage_posts",
  ];
  const missing = requiredPerms.filter((req) => !granted.includes(req));

  const accounts = accountsData.data || [];
  const matchedPage = accounts.find((acc) => acc.id === pageId);

  if (matchedPage?.access_token) {
    const tasks = matchedPage.tasks || [];
    const canPost =
      tasks.length === 0 ||
      tasks.includes("CREATE_CONTENT") ||
      tasks.includes("MANAGE");

    if (missing.includes("pages_read_engagement") || missing.includes("pages_manage_posts")) {
      throw new FacebookPublishError(
        `Your Meta token is missing required permission(s): ${missing.join(", ")}. Re-generate the token in Graph API Explorer with pages_show_list, pages_read_engagement, and pages_manage_posts checked.`,
        403,
        200
      );
    }

    if (!canPost) {
      throw new FacebookPublishError(
        `Your account is linked to Page "${matchedPage.name || pageId}", but lacks Content/Manage permissions (tasks: ${tasks.join(", ")}). Grant Full Control or Content access in Facebook Page Settings.`,
        403,
        200
      );
    }

    return {
      effectiveToken: matchedPage.access_token,
      diagnostic: {
        ok: true,
        tokenType: "user",
        pageId,
        pageName: matchedPage.name,
        grantedPermissions: granted,
        missingPermissions: missing,
        pageTasks: tasks,
        message: `User Token auto-exchanged for Page "${matchedPage.name || pageId}" (${tasks.join(", ") || "Admin"}).`,
      },
    };
  }

  // User token could not resolve the Page via /me/accounts
  const availablePages =
    accounts.length > 0
      ? ` Pages visible to this token: ${accounts.map((a) => `${a.name} (${a.id})`).join(", ")}.`
      : " /me/accounts returned 0 pages (make sure you granted pages_show_list and selected the Page during OAuth consent).";

  throw new FacebookPublishError(
    `FACEBOOK_PAGE_ACCESS_TOKEN is a User Token (${me.name || me.id}) and could not obtain a Page Access Token for FACEBOOK_PAGE_ID="${pageId}".${
      missing.length > 0 ? ` Missing permissions: ${missing.join(", ")}.` : ""
    }${availablePages} Fix: In Meta Graph API Explorer, add pages_show_list + pages_read_engagement + pages_manage_posts, click Generate Access Token, then switch "User or Page" dropdown to your Page and copy that Page Access Token.`,
    403,
    200
  );
}

export async function verifyFacebookConnection(
  creds?: FacebookCredentials
): Promise<FacebookDiagnosticResult> {
  const pageId = creds ? creds.pageId?.trim() : process.env.FACEBOOK_PAGE_ID?.trim();
  const rawToken = creds
    ? creds.pageAccessToken?.trim()
    : process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();

  if (!pageId || !rawToken) {
    return {
      ok: false,
      tokenType: "unknown",
      pageId: pageId || "",
      grantedPermissions: [],
      missingPermissions: ["pages_read_engagement", "pages_manage_posts"],
      pageTasks: [],
      message: creds
        ? "Add Facebook Page ID and Page Access Token in this collection's settings."
        : "Set FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN in .env or .env.local.",
    };
  }

  try {
    const { diagnostic } = await resolvePageTokenAndDiagnose(pageId, rawToken);
    return diagnostic;
  } catch (err) {
    return {
      ok: false,
      tokenType: "unknown",
      pageId,
      grantedPermissions: [],
      missingPermissions: [],
      pageTasks: [],
      message: err instanceof Error ? err.message : "Meta token verification failed.",
    };
  }
}

function formatMetaPostError(error: GraphError | undefined, status: number): FacebookPublishError {
  const code = error?.code;
  const msg = error?.message || `Meta Graph API request failed (${status})`;
  if (code === 200) {
    return new FacebookPublishError(
      `${msg} — Tip: Verify FACEBOOK_PAGE_ID is your numeric Facebook Page ID (not a Group/Personal/Business ID), use a Page Access Token (not a User Token), and ensure both "pages_read_engagement" and "pages_manage_posts" permissions are granted with Full Control/Content admin access on the Page.`,
      403,
      200
    );
  }
  return new FacebookPublishError(msg, status >= 400 ? status : 400, code);
}

/**
 * Publishes text or photo+caption posts (immediate or scheduled) to a Facebook Page
 * via Meta Graph API v26.0.
 */
export async function publishToFacebookPage(
  params: FacebookPublishParams
): Promise<FacebookPublishResult> {
  const pageId = params.credentials
    ? params.credentials.pageId?.trim()
    : process.env.FACEBOOK_PAGE_ID?.trim();
  const rawToken = params.credentials
    ? params.credentials.pageAccessToken?.trim()
    : process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();

  if (!pageId || !rawToken) {
    throw new FacebookPublishError(
      params.credentials
        ? "Facebook Page credentials missing for this account collection. Open Accounts -> Edit to connect Facebook."
        : "Meta Graph API credentials missing. Set FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN in .env or .env.local.",
      400
    );
  }

  let scheduledUnix: number | undefined;
  if (params.scheduledFor) {
    const ms = params.scheduledFor.getTime();
    const minFuture = Date.now() + 10 * 60 * 1000;
    const maxFuture = Date.now() + 30 * 24 * 60 * 60 * 1000;
    if (ms < minFuture || ms > maxFuture) {
      throw new FacebookPublishError(
        "Facebook scheduled_publish_time must be between 10 minutes and 30 days in the future.",
        400
      );
    }
    scheduledUnix = Math.floor(ms / 1000);
  }

  // Resolve and validate Page Access Token (auto-exchanges User Token via /me/accounts if permitted)
  const { effectiveToken } = await resolvePageTokenAndDiagnose(pageId, rawToken);

  const hasImage = Boolean(params.imageUrl?.trim());
  const baseUrl = `${GRAPH_BASE}/${encodeURIComponent(pageId)}`;

  if (hasImage && params.imageUrl) {
    const endpoint = `${baseUrl}/photos`;
    const imageUrl = params.imageUrl.trim();

    if (imageUrl.startsWith("/")) {
      const localPath = resolvePublicFilePath(imageUrl);
      const fileBuffer = await fs.readFile(localPath);
      const ext = path.extname(localPath).toLowerCase();
      const mime =
        ext === ".jpg" || ext === ".jpeg"
          ? "image/jpeg"
          : ext === ".webp"
            ? "image/webp"
            : "image/png";

      const form = new FormData();
      form.append("access_token", effectiveToken);
      form.append("caption", params.message);
      form.append(
        "source",
        new Blob([fileBuffer], { type: mime }),
        path.basename(localPath)
      );

      if (scheduledUnix) {
        form.append("published", "false");
        form.append("scheduled_publish_time", String(scheduledUnix));
      }

      const res = await fetch(endpoint, { method: "POST", body: form });
      const data = (await res.json()) as {
        id?: string;
        post_id?: string;
        error?: GraphError;
      };

      if (!res.ok || data.error) {
        throw formatMetaPostError(data.error, res.status);
      }

      return {
        platformPostId: data.post_id || data.id || `fb-${Date.now()}`,
        status: scheduledUnix ? "scheduled" : "posted",
        scheduledFor: params.scheduledFor ?? null,
      };
    }

    const body = new URLSearchParams({
      access_token: effectiveToken,
      url: imageUrl,
      caption: params.message,
    });
    if (scheduledUnix) {
      body.set("published", "false");
      body.set("scheduled_publish_time", String(scheduledUnix));
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = (await res.json()) as {
      id?: string;
      post_id?: string;
      error?: GraphError;
    };

    if (!res.ok || data.error) {
      throw formatMetaPostError(data.error, res.status);
    }

    return {
      platformPostId: data.post_id || data.id || `fb-${Date.now()}`,
      status: scheduledUnix ? "scheduled" : "posted",
      scheduledFor: params.scheduledFor ?? null,
    };
  }

  // Text-only feed post
  const body = new URLSearchParams({
    access_token: effectiveToken,
    message: params.message,
  });
  if (scheduledUnix) {
    body.set("published", "false");
    body.set("scheduled_publish_time", String(scheduledUnix));
  }

  const res = await fetch(`${baseUrl}/feed`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const data = (await res.json()) as {
    id?: string;
    error?: GraphError;
  };

  if (!res.ok || data.error) {
    throw formatMetaPostError(data.error, res.status);
  }

  return {
    platformPostId: data.id || `fb-${Date.now()}`,
    status: scheduledUnix ? "scheduled" : "posted",
    scheduledFor: params.scheduledFor ?? null,
  };
}

/**
 * Publishes an animated video Reel/post directly to a Facebook Page
 * via Meta Graph API v26.0 (`/{page-id}/videos`).
 */
export async function publishVideoToFacebookPage(params: {
  videoBuffer: Buffer;
  filename: string;
  mimeType: string;
  description: string;
  title?: string;
  credentials?: FacebookCredentials;
}): Promise<FacebookPublishResult> {
  const pageId = params.credentials
    ? params.credentials.pageId?.trim()
    : process.env.FACEBOOK_PAGE_ID?.trim();
  const rawToken = params.credentials
    ? params.credentials.pageAccessToken?.trim()
    : process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();

  if (!pageId || !rawToken) {
    throw new FacebookPublishError(
      params.credentials
        ? "Facebook Page credentials missing for this account collection. Open Accounts -> Edit to connect Facebook."
        : "Meta Graph API credentials missing. Set FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN in .env.",
      400
    );
  }

  const { effectiveToken } = await resolvePageTokenAndDiagnose(pageId, rawToken);
  const endpoint = `https://graph-video.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(
    pageId
  )}/videos`;

  const form = new FormData();
  form.append("access_token", effectiveToken);
  form.append("description", params.description);
  if (params.title) {
    form.append("title", params.title.slice(0, 120));
  }
  form.append(
    "source",
    new Blob([new Uint8Array(params.videoBuffer)], {
      type: params.mimeType || "video/webm",
    }),
    params.filename || "postlok-reel.webm"
  );

  const res = await fetch(endpoint, { method: "POST", body: form });
  const data = (await res.json()) as {
    id?: string;
    error?: GraphError;
  };

  if (!res.ok || data.error) {
    throw formatMetaPostError(data.error, res.status);
  }

  return {
    platformPostId: data.id || `fb-vid-${Date.now()}`,
    status: "posted",
    scheduledFor: null,
  };
}
