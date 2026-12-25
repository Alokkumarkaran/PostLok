const YOUTUBE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
const YOUTUBE_UPLOAD_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";

export class YouTubePublishError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "YouTubePublishError";
    this.statusCode = statusCode;
  }
}

export interface YouTubePublishResult {
  platformPostId: string;
  postUrl: string;
  status: "posted";
}

export interface YouTubeDiagnosticResult {
  ok: boolean;
  channelId?: string;
  channelTitle?: string;
  message: string;
}

export interface YouTubeCredentials {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  privacyStatus?: "public" | "unlisted" | "private";
  categoryId?: string;
}

export function getYouTubePrivacyStatus(
  override?: string
): "public" | "unlisted" | "private" {
  const raw = (override || process.env.YOUTUBE_PRIVACY_STATUS || "public")
    .trim()
    .toLowerCase();
  if (raw === "private" || raw === "unlisted" || raw === "public") {
    return raw;
  }
  return "public";
}

export function isYouTubeConfigured(creds?: YouTubeCredentials): {
  configured: boolean;
  clientIdPresent: boolean;
  clientSecretPresent: boolean;
  refreshTokenPresent: boolean;
  privacyStatus: "public" | "unlisted" | "private";
} {
  const clientId = creds
    ? creds.clientId?.trim()
    : process.env.YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = creds
    ? creds.clientSecret?.trim()
    : process.env.YOUTUBE_CLIENT_SECRET?.trim();
  const refreshToken = creds
    ? creds.refreshToken?.trim()
    : process.env.YOUTUBE_REFRESH_TOKEN?.trim();

  return {
    configured: Boolean(clientId && clientSecret && refreshToken),
    clientIdPresent: Boolean(clientId),
    clientSecretPresent: Boolean(clientSecret),
    refreshTokenPresent: Boolean(refreshToken),
    privacyStatus: creds?.privacyStatus
      ? getYouTubePrivacyStatus(creds.privacyStatus)
      : getYouTubePrivacyStatus(),
  };
}

export async function getYouTubeAccessToken(
  creds?: YouTubeCredentials
): Promise<string> {
  const clientId = creds
    ? creds.clientId?.trim()
    : process.env.YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = creds
    ? creds.clientSecret?.trim()
    : process.env.YOUTUBE_CLIENT_SECRET?.trim();
  const refreshToken = creds
    ? creds.refreshToken?.trim()
    : process.env.YOUTUBE_REFRESH_TOKEN?.trim();

  if (!clientId || !clientSecret || !refreshToken) {
    throw new YouTubePublishError(
      creds
        ? "YouTube Data API v3 credentials missing for this account collection. Open Accounts -> Edit to connect YouTube."
        : "YouTube Data API v3 credentials missing. Set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, and YOUTUBE_REFRESH_TOKEN in backend/.env.",
      400
    );
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetch(YOUTUBE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  const data = (await res.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new YouTubePublishError(
      `YouTube OAuth token refresh failed: ${data.error_description || data.error || res.status}`,
      401
    );
  }

  return data.access_token;
}

export async function verifyYouTubeConnection(
  creds?: YouTubeCredentials
): Promise<YouTubeDiagnosticResult> {
  const cfg = isYouTubeConfigured(creds);
  if (!cfg.configured) {
    return {
      ok: false,
      message: creds
        ? "Add YouTube Client ID, Client Secret, and Refresh Token in this collection's settings."
        : "Set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, and YOUTUBE_REFRESH_TOKEN in backend/.env for free YouTube Shorts uploads.",
    };
  }

  try {
    const accessToken = await getYouTubeAccessToken(creds);
    const res = await fetch(
      `${YOUTUBE_API_BASE}/channels?part=snippet&mine=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    const data = (await res.json()) as {
      items?: Array<{ id?: string; snippet?: { title?: string } }>;
      error?: { message?: string };
    };

    if (!res.ok || data.error) {
      return {
        ok: false,
        message:
          data.error?.message || `YouTube channel lookup failed (${res.status}).`,
      };
    }

    const ch = data.items?.[0];
    if (!ch?.id) {
      return {
        ok: false,
        message:
          "OAuth token is valid, but no YouTube channel was found on this Google account.",
      };
    }

    return {
      ok: true,
      channelId: ch.id,
      channelTitle: ch.snippet?.title,
      message: `Connected to YouTube Channel "${ch.snippet?.title || ch.id}" (${cfg.privacyStatus} Shorts).`,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error ? err.message : "YouTube verification failed.",
    };
  }
}

export async function publishShortToYouTube(params: {
  videoBuffer: Buffer;
  mimeType?: string;
  title: string;
  description: string;
  tags?: string[];
  privacyStatus?: "public" | "unlisted" | "private";
  categoryId?: string;
  credentials?: YouTubeCredentials;
}): Promise<YouTubePublishResult> {
  const accessToken = await getYouTubeAccessToken(params.credentials);
  const privacyStatus =
    params.privacyStatus ||
    (params.credentials?.privacyStatus
      ? getYouTubePrivacyStatus(params.credentials.privacyStatus)
      : getYouTubePrivacyStatus());
  const categoryId =
    params.categoryId?.trim() ||
    params.credentials?.categoryId?.trim() ||
    process.env.YOUTUBE_CATEGORY_ID?.trim() ||
    "22";

  const cleanTitle = params.title.trim().slice(0, 100) || "PostLok #Shorts";
  const cleanDescription = params.description.trim().slice(0, 5000);
  const cleanTags = (params.tags || [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 15);

  const metadata = {
    snippet: {
      title: cleanTitle,
      description: cleanDescription,
      tags: cleanTags,
      categoryId,
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
    },
  };

  // Step 1: Initiate YouTube resumable upload session
  const initRes = await fetch(YOUTUBE_UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(params.videoBuffer.byteLength),
      "X-Upload-Content-Type": params.mimeType || "video/mp4",
    },
    body: JSON.stringify(metadata),
  });

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => "");
    throw new YouTubePublishError(
      `YouTube upload init failed (${initRes.status}): ${errText.slice(0, 260)}`,
      initRes.status
    );
  }

  const uploadLocation = initRes.headers.get("location");
  if (!uploadLocation) {
    throw new YouTubePublishError(
      "YouTube did not return a resumable upload Location header.",
      502
    );
  }

  // Step 2: Upload MP4 bytes directly to Google's resumable upload session
  const uploadRes = await fetch(uploadLocation, {
    method: "PUT",
    headers: {
      "Content-Type": params.mimeType || "video/mp4",
      "Content-Length": String(params.videoBuffer.byteLength),
    },
    body: new Uint8Array(params.videoBuffer),
  });

  const uploadData = (await uploadRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };

  if (!uploadRes.ok || !uploadData.id) {
    throw new YouTubePublishError(
      uploadData.error?.message ||
        `YouTube video upload failed (${uploadRes.status}).`,
      uploadRes.status >= 400 ? uploadRes.status : 500
    );
  }

  return {
    platformPostId: uploadData.id,
    postUrl: `https://youtube.com/shorts/${uploadData.id}`,
    status: "posted",
  };
}
