"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  CloudDownload,
  HardDrive,
  Play,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useAppUser } from "@/components/providers/UserContext";
import {
  getOfflinePreferences,
  getPendingSyncOperations,
  getSyncMeta,
  getUserQuestionSets,
  saveOfflinePreferences,
  saveSyncMeta,
} from "@/lib/offline/db";
import {
  cleanupOptionalOfflineCaches,
  formatBytes,
  getStorageUsageSummary,
  type StorageUsageSummary,
} from "@/lib/offline/storage-manager";
import {
  computeManifestDiff,
  synchronizeQuestionBank,
  type ManifestDiffSummary,
  type SyncProgressState,
} from "@/lib/offline/sync-engine";
import { formatRelativeDate } from "@/lib/utils/format";
import type { OfflineQuestionSetRecord } from "@/types/offline";

export function QuestionBankSyncCard() {
  const user = useAppUser();
  const userId = user?.userId ?? "";
  const { isOnline, isOffline } = useOnlineStatus();

  const [localSets, setLocalSets] = useState<OfflineQuestionSetRecord[]>([]);
  const [diff, setDiff] = useState<ManifestDiffSummary | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [dismissedUpdateKey, setDismissedUpdateKey] = useState<string | null>(null);
  const [pendingOpsCount, setPendingOpsCount] = useState(0);
  const [storage, setStorage] = useState<StorageUsageSummary | null>(null);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[] | null>(null);
  const [showSubjectPicker, setShowSubjectPicker] = useState(false);

  const [syncProgress, setSyncProgress] = useState<SyncProgressState | null>(null);
  const isSyncing =
    syncProgress !== null &&
    syncProgress.phase !== "idle" &&
    syncProgress.phase !== "completed" &&
    syncProgress.phase !== "error";

  const refreshState = useCallback(async () => {
    if (!userId) return;
    const [sets, meta, prefs, queue, storageEst] = await Promise.all([
      getUserQuestionSets(userId),
      getSyncMeta(userId),
      getOfflinePreferences(userId),
      getPendingSyncOperations(userId),
      getStorageUsageSummary(userId),
    ]);
    setLocalSets(sets.filter((s) => !s.isWithdrawn));
    setLastSyncAt(meta.lastSyncAt);
    setDismissedUpdateKey(meta.dismissedUpdateKey);
    setSelectedSubjectIds(prefs.selectedSubjectIds);
    setPendingOpsCount(queue.length);
    setStorage(storageEst);

    if (typeof navigator !== "undefined" && navigator.onLine) {
      try {
        const nextDiff = await computeManifestDiff(userId, prefs.selectedSubjectIds);
        setDiff(nextDiff);
      } catch {
        // Ignore transient offline/manifest check failure
      }
    }
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void refreshState();
    });
    const onSyncUpdated = () => void refreshState();
    window.addEventListener("praevail:sync-updated", onSyncUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("praevail:sync-updated", onSyncUpdated);
    };
  }, [refreshState]);

  async function handleSyncAll(overrideSubjectIds?: string[] | null) {
    if (!userId || isSyncing) return;
    const result = await synchronizeQuestionBank({
      userId,
      selectedSubjectIds: overrideSubjectIds !== undefined ? overrideSubjectIds : selectedSubjectIds,
      onProgress: (p) => setSyncProgress(p),
    });
    setSyncProgress(result);
    await refreshState();
    window.dispatchEvent(new CustomEvent("praevail:sync-updated"));
  }

  async function handleToggleSubject(subjectId: string) {
    if (!userId || !diff) return;
    const allIds = diff.manifest.subjects.map((s) => s.id);
    const current = selectedSubjectIds ?? allIds;
    const next = current.includes(subjectId)
      ? current.filter((id) => id !== subjectId)
      : [...current, subjectId];
    const normalized = next.length === allIds.length ? null : next;
    setSelectedSubjectIds(normalized);
    const prefs = await getOfflinePreferences(userId);
    await saveOfflinePreferences({ ...prefs, selectedSubjectIds: normalized });
    const nextDiff = await computeManifestDiff(userId, normalized);
    setDiff(nextDiff);
  }

  const totalAvailableSets = diff
    ? diff.manifest.questionSets.filter(
        (s) => s.offlinePolicy !== "disabled" && !s.isWithdrawn
      ).length
    : localSets.length;
  const downloadedSetsCount = localSets.length;
  const downloadedQuestionsCount = localSets.reduce((sum, s) => sum + s.questionCount, 0);
  const pendingUpdatesCount = diff ? diff.newSets.length + diff.updatedSets.length : 0;
  const currentUpdateKey = diff
    ? [...diff.newSets, ...diff.updatedSets].map((s) => `${s.id}:${s.version}`).join(",")
    : "";
  const showUpdateBanner =
    isOnline &&
    pendingUpdatesCount > 0 &&
    currentUpdateKey.length > 0 &&
    currentUpdateKey !== dismissedUpdateKey &&
    !isSyncing;

  const overallPct =
    syncProgress && syncProgress.overallTotalQuestions > 0
      ? Math.round(
          (syncProgress.overallDownloadedQuestions / syncProgress.overallTotalQuestions) * 100
        )
      : 0;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <CloudDownload className="h-4 w-4 text-primary" />
              Question Bank Synchronization
            </CardTitle>
            <CardDescription className="mt-0.5">
              Download questions once to study offline and save mobile data.
            </CardDescription>
          </div>
          <Badge variant={isOffline ? "warning" : "success"} className="gap-1">
            {isOffline ? (
              <>
                <WifiOff className="h-3 w-3" />
                Offline
              </>
            ) : (
              "Online"
            )}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {showUpdateBanner && diff && (
          <div className="flex items-start justify-between gap-3 rounded-lg border border-primary/25 bg-accent/60 p-3 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-foreground">New questions available</p>
              <p className="text-muted-foreground">
                {pendingUpdatesCount} question set{pendingUpdatesCount === 1 ? "" : "s"} ready to
                download ({formatBytes(diff.estimatedDownloadBytes)} est.).
              </p>
              <Button size="sm" className="mt-1 h-7 text-xs" onClick={() => void handleSyncAll()}>
                Sync Updates
              </Button>
            </div>
            <button
              type="button"
              aria-label="Dismiss update notification"
              onClick={async () => {
                setDismissedUpdateKey(currentUpdateKey);
                const meta = await getSyncMeta(userId);
                await saveSyncMeta({ ...meta, dismissedUpdateKey: currentUpdateKey });
              }}
              className="rounded p-1 text-muted-foreground hover:bg-secondary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {isOffline && (
          <Alert>
            You are offline. Your downloaded questions ({downloadedQuestionsCount}) are still
            available. Connect to the internet to check for updates.
          </Alert>
        )}

        <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
          <div className="rounded-lg border border-border/70 bg-secondary/30 p-2.5">
            <p className="text-muted-foreground">Available Sets</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground">{totalAvailableSets}</p>
          </div>
          <div className="rounded-lg border border-border/70 bg-secondary/30 p-2.5">
            <p className="text-muted-foreground">Downloaded</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground">
              {downloadedSetsCount} ({downloadedQuestionsCount} Qs)
            </p>
          </div>
          <div className="rounded-lg border border-border/70 bg-secondary/30 p-2.5">
            <p className="text-muted-foreground">Updates</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground">
              {pendingUpdatesCount} pending
            </p>
          </div>
          <div className="rounded-lg border border-border/70 bg-secondary/30 p-2.5">
            <p className="text-muted-foreground">Last Sync</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground truncate">
              {lastSyncAt ? formatRelativeDate(lastSyncAt) : "Never"}
            </p>
          </div>
        </div>

        {syncProgress && syncProgress.phase !== "idle" && (
          <div className="space-y-2 rounded-lg border border-border/80 bg-secondary/20 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">{syncProgress.message}</span>
              {syncProgress.overallTotalQuestions > 0 && (
                <span className="text-muted-foreground shrink-0">
                  {syncProgress.overallDownloadedQuestions}/{syncProgress.overallTotalQuestions} Qs
                </span>
              )}
            </div>
            {syncProgress.overallTotalQuestions > 0 && <Progress value={overallPct} />}
            {Object.values(syncProgress.subjectProgress).length > 0 && (
              <div className="space-y-1 pt-1">
                {Object.values(syncProgress.subjectProgress).map((sp) => (
                  <div key={sp.subjectId} className="flex justify-between text-muted-foreground">
                    <span>{sp.subjectTitle}</span>
                    <span>
                      {sp.downloadedQuestions}/{sp.totalQuestions} questions downloaded
                    </span>
                  </div>
                ))}
              </div>
            )}
            {syncProgress.phase === "completed" && (
              <p className="flex items-center gap-1.5 font-medium text-success pt-1">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                Question bank updated successfully.
              </p>
            )}
            {syncProgress.phase === "error" && syncProgress.error && (
              <p className="text-destructive pt-1">{syncProgress.error}</p>
            )}
          </div>
        )}

        {showSubjectPicker && diff && diff.manifest.subjects.length > 0 && (
          <div className="space-y-2 rounded-lg border border-border/80 p-3 text-xs">
            <p className="font-medium text-foreground">
              Choose subjects to synchronize (saves mobile data):
            </p>
            <div className="flex flex-wrap gap-2">
              {diff.manifest.subjects.map((sub) => {
                const checked =
                  selectedSubjectIds === null || selectedSubjectIds.includes(sub.id);
                return (
                  <label
                    key={sub.id}
                    className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 hover:bg-secondary/60"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => void handleToggleSubject(sub.id)}
                      className="accent-primary"
                    />
                    <span>{sub.title}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <HardDrive className="h-3.5 w-3.5" />
            <span>
              Local data:{" "}
              {storage
                ? formatBytes(storage.estimatedQuestionBytes + storage.mediaBytes)
                : "0 B"}
              {pendingOpsCount > 0 ? ` • ${pendingOpsCount} pending activity` : ""}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {downloadedQuestionsCount > 0 && (
              <Button variant="outline" size="sm" asChild>
                <Link href="/practice">
                  <Play className="h-3.5 w-3.5" />
                  Practice Offline
                </Link>
              </Button>
            )}
            {isOnline && diff && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSubjectPicker((p) => !p)}
              >
                {showSubjectPicker ? "Hide Subjects" : "Select Subjects"}
              </Button>
            )}
            {downloadedSetsCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                title="Clear downloaded questions to free device space"
                onClick={async () => {
                  await cleanupOptionalOfflineCaches(userId);
                  setSyncProgress(null);
                  await refreshState();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Free Space
              </Button>
            )}
            <Button
              size="sm"
              disabled={isOffline || isSyncing}
              onClick={() => void handleSyncAll()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
              {isSyncing ? "Synchronizing..." : "Sync All Questions"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
