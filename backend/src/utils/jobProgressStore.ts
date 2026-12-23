export interface StudioJobProgress {
  step: number; // 0..5 (5 = finished)
  progressPct: number;
  message: string;
  done: boolean;
  error?: string;
  warning?: string;
  updatedAt: number;
}

declare global {
  var _postLokStudioJobs: Map<string, StudioJobProgress> | undefined;
}

function getStore(): Map<string, StudioJobProgress> {
  if (!global._postLokStudioJobs) {
    global._postLokStudioJobs = new Map<string, StudioJobProgress>();
  }
  return global._postLokStudioJobs;
}

export function setStudioJobProgress(
  jobId: string | undefined,
  state: Omit<StudioJobProgress, "updatedAt">
) {
  if (!jobId) return;
  const store = getStore();
  store.set(jobId, { ...state, updatedAt: Date.now() });

  // Evict stale entries older than 10 minutes
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [k, v] of store.entries()) {
    if (v.updatedAt < cutoff) {
      store.delete(k);
    }
  }
}

export function getStudioJobProgress(
  jobId: string
): StudioJobProgress | null {
  const entry = getStore().get(jobId);
  return entry || null;
}
