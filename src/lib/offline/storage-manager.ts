"use client";

import {
  clearRemovableQuestionCaches,
  getUserMediaTotalBytes,
  getUserQuestionSets,
} from "@/lib/offline/db";

export interface StorageUsageSummary {
  supported: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
  availableBytes: number | null;
  persisted: boolean | null;
  estimatedQuestionBytes: number;
  mediaBytes: number;
}

export async function getStorageUsageSummary(userId: string): Promise<StorageUsageSummary> {
  const [sets, mediaBytes] = await Promise.all([
    getUserQuestionSets(userId),
    getUserMediaTotalBytes(userId),
  ]);
  const estimatedQuestionBytes = sets.reduce((sum, s) => sum + (s.estimatedBytes || 0), 0);

  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  let persisted: boolean | null = null;
  let supported = false;

  if (typeof navigator !== "undefined" && navigator.storage) {
    if (typeof navigator.storage.estimate === "function") {
      try {
        const est = await navigator.storage.estimate();
        quotaBytes = typeof est.quota === "number" ? est.quota : null;
        usageBytes = typeof est.usage === "number" ? est.usage : null;
        supported = true;
      } catch {
        // Ignore estimate errors
      }
    }
    if (typeof navigator.storage.persisted === "function") {
      try {
        persisted = await navigator.storage.persisted();
      } catch {
        persisted = null;
      }
    }
  }

  const availableBytes =
    quotaBytes !== null && usageBytes !== null ? Math.max(0, quotaBytes - usageBytes) : null;

  return {
    supported,
    quotaBytes,
    usageBytes,
    availableBytes,
    persisted,
    estimatedQuestionBytes,
    mediaBytes,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.storage &&
    typeof navigator.storage.persist === "function"
  ) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

export async function hasEnoughSpaceForDownload(
  userId: string,
  requiredBytes: number
): Promise<{ ok: boolean; availableBytes: number | null }> {
  const summary = await getStorageUsageSummary(userId);
  if (summary.availableBytes === null) {
    return { ok: true, availableBytes: null };
  }
  // Keep a 2 MB safety buffer so pending activity and browser state never hit hard quota
  const safetyBuffer = 2 * 1024 * 1024;
  return {
    ok: summary.availableBytes >= requiredBytes + safetyBuffer,
    availableBytes: summary.availableBytes,
  };
}

export async function cleanupOptionalOfflineCaches(userId: string): Promise<void> {
  await clearRemovableQuestionCaches(userId);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "Unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
