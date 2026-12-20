import { resolvePageTokenAndDiagnose } from "./facebookPublisher";

const GRAPH_API_VERSION = "v26.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

export class InstagramPublishError extends Error {
  statusCode: number;
  metaCode?: number;

  constructor(message: string, statusCode = 400, metaCode?: number) {
    super(message);
    this.name = "InstagramPublishError";
    this.statusCode = statusCode;
    this.metaCode = metaCode;
  }
}

export interface InstagramPublishResult {
  platformPostId: string;
  postUrl?: string;
  status: "posted";
}

export interface InstagramDiagnosticResult {
  ok: boolean;
  igAccountId?: string;
  username?: string;
  name?: string;
  message: string;
}

export function getPublicBackendOrigin(): string {
  return (
    process.env.PUBLIC_BACKEND_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    ""
  ).replace(/\/+$/, "");
}

export function isInstagramMediaPublicUrlReady(): boolean {
  const provider = (process.env.IMAGE_STORAGE_PROVIDER || "local").toLowerCase();
  if (
    provider === "cloudinary" &&
    process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
    process.env.CLOUDINARY_UPLOAD_PRESET?.trim()
  ) {
    return true;
  }
  if (
    provider === "s3" &&
    process.env.S3_PUBLIC_BASE_URL?.trim() &&
    process.env.S3_BUCKET?.trim()
  ) {
    return true;
  }
  const origin = getPublicBackendOrigin();
  return /^https:\/\//i.test(origin);
}

export interface InstagramCredentials {
  accountId?: string;
  accessToken?: string;
  fbPageId?: string;
  fbAccessToken?: string;
}

export function isInstagramConfigured(creds?: InstagramCredentials): {
  configured: boolean;
  accountIdPresent: boolean;
  tokenPresent: boolean;
  viaLinkedFacebookPage: boolean;
  mediaPublicUrlReady: boolean;
} {
  const igId = creds
    ? creds.accountId?.trim()
    : process.env.INSTAGRAM_ACCOUNT_ID?.trim();
  const igToken = creds
    ? creds.accessToken?.trim()
    : process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
  const fbPageId = creds
    ? creds.fbPageId?.trim()
    : process.env.FACEBOOK_PAGE_ID?.trim();
  const fbToken = creds
    ? creds.fbAccessToken?.trim()
    : process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();

  const explicitConfigured = Boolean(igId && (igToken || fbToken));
  const viaLinkedFacebookPage = !igId && Boolean(fbPageId && fbToken);

  return {
    configured: explicitConfigured || viaLinkedFacebookPage,
    accountIdPresent: Boolean(igId),
    tokenPresent: Boolean(igToken || fbToken),
    viaLinkedFacebookPage,
    mediaPublicUrlReady: isInstagramMediaPublicUrlReady(),
  };
}

interface GraphError {
  message?: string;
  code?: number;
  error_subcode?: number;
}

async function resolveInstagramCredentials(creds?: InstagramCredentials): Promise<{
  igAccountId: string;
  accessToken: string;
  username?: string;
  name?: string;
}> {
  const explicitIgId = creds
    ? creds.accountId?.trim()
    : process.env.INSTAGRAM_ACCOUNT_ID?.trim();
  const explicitToken = creds
    ? creds.accessToken?.trim()
    : process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
  const fbPageId = creds
    ? creds.fbPageId?.trim()
    : process.env.FACEBOOK_PAGE_ID?.trim();
  const fbRawToken = creds
    ? creds.fbAccessToken?.trim()
    : process.env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();

  let accessToken = explicitToken || "";

  if (!accessToken && fbPageId && fbRawToken) {
    try {
      const resolved = await resolvePageTokenAndDiagnose(fbPageId, fbRawToken);
      accessToken = resolved.effectiveToken;
    } catch {
      accessToken = fbRawToken;
    }
  }

  if (!accessToken) {
    throw new InstagramPublishError(
      "Instagram credentials missing. Set INSTAGRAM_ACCOUNT_ID + INSTAGRAM_ACCESS_TOKEN (or link your Instagram Professional account to FACEBOOK_PAGE_ID).",
      400
    );
  }

  if (explicitIgId) {
    const profileRes = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(explicitIgId)}?fields=id,username,name&access_token=${encodeURIComponent(accessToken)}`
    );
    const profile = (await profileRes.json()) as {
      id?: string;
      username?: string;
      name?: string;
      error?: GraphError;
    };
    if (profile.error) {
      throw new InstagramPublishError(
        `Instagram account error (${profile.error.code ?? "auth"}): ${profile.error.message || "Could not access Instagram account."}`,
        profileRes.status >= 400 ? profileRes.status : 400,
        profile.error.code
      );
    }
    return {
      igAccountId: profile.id || explicitIgId,
      accessToken,
      username: profile.username,
      name: profile.name,
    };
  }

  if (!fbPageId) {
    throw new InstagramPublishError(
      "Set INSTAGRAM_ACCOUNT_ID or FACEBOOK_PAGE_ID (with a linked Instagram Business/Creator account).",
      400
    );
  }

  const pageRes = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}?fields=instagram_business_account{id,username,name}&access_token=${encodeURIComponent(accessToken)}`
  );
  const pageData = (await pageRes.json()) as {
    instagram_business_account?: {
      id?: string;
      username?: string;
      name?: string;
    };
    error?: GraphError;
  };

  if (pageData.error) {
    throw new InstagramPublishError(
      `Meta Graph error (${pageData.error.code ?? "auth"}): ${pageData.error.message || "Failed to look up linked Instagram account."}`,
      400,
      pageData.error.code
    );
  }

  const linked = pageData.instagram_business_account;
  if (!linked?.id) {
    throw new InstagramPublishError(
      `Facebook Page ${fbPageId} has no linked Instagram Professional account. Link an Instagram Business/Creator account to your Facebook Page or set INSTAGRAM_ACCOUNT_ID.`,
      400
    );
  }

  return {
    igAccountId: linked.id,
    accessToken,
    username: linked.username,
    name: linked.name,
  };
}

export async function verifyInstagramConnection(
  creds?: InstagramCredentials
): Promise<InstagramDiagnosticResult> {
  const cfg = isInstagramConfigured(creds);
  if (!cfg.configured) {
    return {
      ok: false,
      message: creds
        ? "Connect Instagram Account ID + Token (or link an Instagram Professional account to this collection's Facebook Page)."
        : "Set INSTAGRAM_ACCOUNT_ID + INSTAGRAM_ACCESS_TOKEN, or link an Instagram Professional account to your FACEBOOK_PAGE_ID.",
    };
  }
  try {
    const resolved = await resolveInstagramCredentials(creds);
    return {
      ok: true,
      igAccountId: resolved.igAccountId,
      username: resolved.username,
      name: resolved.name,
      message: resolved.username
        ? `Connected to Instagram @${resolved.username} (${resolved.igAccountId}).`
        : `Connected to Instagram Account ${resolved.igAccountId}.`,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : "Instagram Graph API verification failed.",
    };
  }
}

function resolvePublicHttpsMediaUrl(rawUrl: string): string {
  const clean = rawUrl.trim();
  if (/^https:\/\//i.test(clean)) {
    return clean;
  }
  const origin = getPublicBackendOrigin();
  if (clean.startsWith("/") && /^https:\/\//i.test(origin)) {
    return `${origin}${clean}`;
  }
  throw new InstagramPublishError(
    "Instagram Graph API requires a public HTTPS media URL. Set IMAGE_STORAGE_PROVIDER=cloudinary (recommended) or PUBLIC_BACKEND_URL=https://your-backend-domain in backend/.env.",
    400
  );
}

async function waitForContainerReady(
  creationId: string,
  accessToken: string,
  timeoutMs = 90_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(creationId)}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`
    );
    const data = (await res.json()) as {
      status_code?: string;
      status?: string;
      error?: GraphError;
    };
    if (data.error) {
      throw new InstagramPublishError(
        data.error.message || "Instagram media processing failed.",
        400,
        data.error.code
      );
    }
    const code = (data.status_code || "").toUpperCase();
    if (code === "FINISHED" || code === "PUBLISHED") {
      return;
    }
    if (code === "ERROR" || code === "EXPIRED") {
      throw new InstagramPublishError(
        `Instagram rejected media container (${code}): ${data.status || "check aspect ratio/codec/public URL"}.`,
        400
      );
    }
    await new Promise((r) => setTimeout(r, 2500));
  }

  throw new InstagramPublishError(
    "Timed out waiting for Instagram media container to finish processing.",
    504
  );
}

async function fetchMediaPermalink(
  mediaId: string,
  accessToken: string
): Promise<string | undefined> {
  try {
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(mediaId)}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`
    );
    const data = (await res.json()) as { permalink?: string };
    return data.permalink;
  } catch {
    return undefined;
  }
}

export async function publishPhotoToInstagram(params: {
  imageUrl: string;
  caption: string;
  credentials?: InstagramCredentials;
}): Promise<InstagramPublishResult> {
  const publicUrl = resolvePublicHttpsMediaUrl(params.imageUrl);
  const { igAccountId, accessToken } = await resolveInstagramCredentials(
    params.credentials
  );

  const createBody = new URLSearchParams({
    image_url: publicUrl,
    caption: params.caption.slice(0, 2200),
    access_token: accessToken,
  });

  const createRes = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(igAccountId)}/media`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: createBody.toString(),
    }
  );
  const createData = (await createRes.json()) as {
    id?: string;
    error?: GraphError;
  };
  if (!createRes.ok || createData.error || !createData.id) {
    throw new InstagramPublishError(
      createData.error?.message || "Failed to create Instagram image container.",
      createRes.status >= 400 ? createRes.status : 400,
      createData.error?.code
    );
  }

  await waitForContainerReady(createData.id, accessToken, 45_000);

  const pubBody = new URLSearchParams({
    creation_id: createData.id,
    access_token: accessToken,
  });
  const pubRes = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(igAccountId)}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: pubBody.toString(),
    }
  );
  const pubData = (await pubRes.json()) as {
    id?: string;
    error?: GraphError;
  };
  if (!pubRes.ok || pubData.error || !pubData.id) {
    throw new InstagramPublishError(
      pubData.error?.message || "Failed to publish Instagram image.",
      pubRes.status >= 400 ? pubRes.status : 400,
      pubData.error?.code
    );
  }

  const permalink = await fetchMediaPermalink(pubData.id, accessToken);
  return {
    platformPostId: pubData.id,
    postUrl: permalink,
    status: "posted",
  };
}

export async function publishReelToInstagram(params: {
  videoUrl: string;
  caption: string;
  credentials?: InstagramCredentials;
}): Promise<InstagramPublishResult> {
  const publicUrl = resolvePublicHttpsMediaUrl(params.videoUrl);
  const { igAccountId, accessToken } = await resolveInstagramCredentials(
    params.credentials
  );

  const createBody = new URLSearchParams({
    media_type: "REELS",
    video_url: publicUrl,
    caption: params.caption.slice(0, 2200),
    share_to_feed: "true",
    access_token: accessToken,
  });

  const createRes = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(igAccountId)}/media`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: createBody.toString(),
    }
  );
  const createData = (await createRes.json()) as {
    id?: string;
    error?: GraphError;
  };
  if (!createRes.ok || createData.error || !createData.id) {
    throw new InstagramPublishError(
      createData.error?.message || "Failed to create Instagram Reel container.",
      createRes.status >= 400 ? createRes.status : 400,
      createData.error?.code
    );
  }

  await waitForContainerReady(createData.id, accessToken, 120_000);

  const pubBody = new URLSearchParams({
    creation_id: createData.id,
    access_token: accessToken,
  });
  const pubRes = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(igAccountId)}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: pubBody.toString(),
    }
  );
  const pubData = (await pubRes.json()) as {
    id?: string;
    error?: GraphError;
  };
  if (!pubRes.ok || pubData.error || !pubData.id) {
    throw new InstagramPublishError(
      pubData.error?.message || "Failed to publish Instagram Reel.",
      pubRes.status >= 400 ? pubRes.status : 400,
      pubData.error?.code
    );
  }

  const permalink = await fetchMediaPermalink(pubData.id, accessToken);
  return {
    platformPostId: pubData.id,
    postUrl: permalink,
    status: "posted",
  };
}
