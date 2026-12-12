"use client";

import { apiFetch } from "@/lib/http/client";
import { warmStudentShellRoutes, requestSwBackgroundSync } from "@/lib/pwa/sw-bridge";
import {
  deleteSyncOperation,
  getMediaAsset,
  getOfflinePreferences,
  getPendingSyncOperations,
  getSyncMeta,
  getUserPracticeSessions,
  getUserQuestionSets,
  markQuestionSetWithdrawn,
  saveMediaAsset,
  savePracticeSession,
  saveQuestionSetBundle,
  saveSubjectsAndTopics,
  saveSyncMeta,
} from "@/lib/offline/db";
import {
  hasEnoughSpaceForDownload,
  requestPersistentStorage,
} from "@/lib/offline/storage-manager";
import type { SanitizedQuestionDTO } from "@/types/domain";
import type {
  OfflineAvailabilityPolicy,
  OfflineQuestionRecord,
  QuestionSetKind,
  SyncManifestResponse,
  SyncManifestSetItem,
} from "@/types/offline";

export type SyncPhase =
  | "idle"
  | "preparing"
  | "checking"
  | "downloading"
  | "saving"
  | "verifying"
  | "syncing_activity"
  | "completed"
  | "error";

export interface SubjectSyncProgress {
  subjectId: string;
  subjectTitle: string;
  downloadedQuestions: number;
  totalQuestions: number;
}

export interface SyncProgressState {
  phase: SyncPhase;
  message: string;
  currentSubjectTitle: string | null;
  subjectProgress: Record<string, SubjectSyncProgress>;
  overallDownloadedQuestions: number;
  overallTotalQuestions: number;
  updatedSetsCount: number;
  error: string | null;
}

interface SetChunkResponse {
  setId: string;
  kind: QuestionSetKind;
  subjectId: string;
  topicId: string | null;
  version: number;
  contentChecksum: string;
  offlinePolicy: OfflineAvailabilityPolicy;
  isWithdrawn: boolean;
  totalQuestions: number;
  nextCursor: number | null;
  questions: SanitizedQuestionDTO[];
}

const activeSyncs = new Map<string, Promise<SyncProgressState>>();
const lastAutoCheckAt = new Map<string, number>();
const AUTO_CHECK_COOLDOWN_MS = 3 * 60 * 1000;

function makeInitialProgress(): SyncProgressState {
  return {
    phase: "preparing",
    message: "Preparing synchronization...",
    currentSubjectTitle: null,
    subjectProgress: {},
    overallDownloadedQuestions: 0,
    overallTotalQuestions: 0,
    updatedSetsCount: 0,
    error: null,
  };
}

function isValidSanitizedQuestion(q: unknown): q is SanitizedQuestionDTO {
  if (!q || typeof q !== "object") return false;
  const obj = q as Record<string, unknown>;
  return (
    typeof obj.id === "string" &&
    obj.id.length > 0 &&
    typeof obj.question_type === "string" &&
    typeof obj.prompt_markdown === "string"
  );
}

export interface ManifestDiffSummary {
  manifest: SyncManifestResponse;
  newSets: SyncManifestSetItem[];
  updatedSets: SyncManifestSetItem[];
  withdrawnLocalKeys: Array<{ id: string; kind: QuestionSetKind }>;
  unchangedSets: SyncManifestSetItem[];
  estimatedDownloadBytes: number;
}

export async function computeManifestDiff(
  userId: string,
  selectedSubjectIds?: string[] | null
): Promise<ManifestDiffSummary> {
  const [manifest, localSets] = await Promise.all([
    apiFetch<SyncManifestResponse>("/api/sync/manifest", { method: "GET" }),
    getUserQuestionSets(userId),
  ]);

  const localMap = new Map(localSets.map((s) => [`${s.kind}::${s.id}`, s]));
  const filterSet =
    selectedSubjectIds && selectedSubjectIds.length > 0 ? new Set(selectedSubjectIds) : null;

  const eligibleSets = manifest.questionSets.filter(
    (s) => s.offlinePolicy !== "disabled" && !s.isWithdrawn && (!filterSet || filterSet.has(s.subjectId))
  );

  const newSets: SyncManifestSetItem[] = [];
  const updatedSets: SyncManifestSetItem[] = [];
  const unchangedSets: SyncManifestSetItem[] = [];

  for (const remote of eligibleSets) {
    const local = localMap.get(`${remote.kind}::${remote.id}`);
    if (!local) {
      newSets.push(remote);
    } else if (
      local.version !== remote.version ||
      local.contentChecksum !== remote.contentChecksum ||
      local.isWithdrawn
    ) {
      updatedSets.push(remote);
    } else {
      unchangedSets.push(remote);
    }
  }

  const remoteAllKeys = new Set(
    manifest.questionSets
      .filter((s) => s.offlinePolicy !== "disabled" && !s.isWithdrawn)
      .map((s) => `${s.kind}::${s.id}`)
  );
  const withdrawnLocalKeys: Array<{ id: string; kind: QuestionSetKind }> = [];
  for (const local of localSets) {
    if (!local.isWithdrawn && !remoteAllKeys.has(`${local.kind}::${local.id}`)) {
      withdrawnLocalKeys.push({ id: local.id, kind: local.kind });
    }
  }

  const estimatedDownloadBytes = [...newSets, ...updatedSets].reduce(
    (sum, s) => sum + s.estimatedBytes,
    0
  );

  return {
    manifest,
    newSets,
    updatedSets,
    withdrawnLocalKeys,
    unchangedSets,
    estimatedDownloadBytes,
  };
}

export async function checkManifestForUpdates(
  userId: string,
  options?: { force?: boolean }
): Promise<{ pendingUpdatesCount: number; manifest: SyncManifestResponse | null }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { pendingUpdatesCount: 0, manifest: null };
  }

  const now = Date.now();
  const last = lastAutoCheckAt.get(userId) ?? 0;
  if (!options?.force && now - last < AUTO_CHECK_COOLDOWN_MS) {
    const meta = await getSyncMeta(userId);
    return { pendingUpdatesCount: meta.lastKnownUpdatesCount, manifest: null };
  }
  lastAutoCheckAt.set(userId, now);

  try {
    const prefs = await getOfflinePreferences(userId);
    const diff = await computeManifestDiff(userId, prefs.selectedSubjectIds);
    const pendingUpdatesCount = diff.newSets.length + diff.updatedSets.length;
    const prevMeta = await getSyncMeta(userId);
    await saveSyncMeta({
      ...prevMeta,
      userId,
      lastManifestCheckAt: new Date().toISOString(),
      lastKnownUpdatesCount: pendingUpdatesCount,
    });
    return { pendingUpdatesCount, manifest: diff.manifest };
  } catch {
    return { pendingUpdatesCount: 0, manifest: null };
  }
}

export async function flushSyncQueue(userId: string): Promise<{
  syncedCount: number;
  failedCount: number;
  errors: string[];
}> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { syncedCount: 0, failedCount: 0, errors: [] };
  }

  const queue = await getPendingSyncOperations(userId);
  if (queue.length === 0) {
    return { syncedCount: 0, failedCount: 0, errors: [] };
  }

  let syncedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];
  const nowMs = Date.now();

  for (const item of queue) {
    if (item.nextRetryAt && new Date(item.nextRetryAt).getTime() > nowMs) {
      continue;
    }

    try {
      if (item.type === "practice_completion") {
        const res = await apiFetch<{
          attemptId: string;
          correctCount: number;
          totalQuestions: number;
          scorePercentage: number;
        }>("/api/sync/activity", {
          method: "POST",
          body: JSON.stringify({
            operationId: item.operationId,
            type: "practice_completion",
            payload: item.payload,
          }),
        });

        // Mark matching local practice session as synced
        const sessionId = String(item.payload.sessionId ?? "");
        if (sessionId) {
          const sessions = await getUserPracticeSessions(userId);
          const match = sessions.find((s) => s.sessionId === sessionId);
          if (match) {
            await savePracticeSession({
              ...match,
              syncStatus: "synced",
              syncError: null,
              serverSummary: res,
            });
          }
        }
      } else if (item.type === "offline_assessment_submit") {
        await apiFetch("/api/assessments/offline-submit", {
          method: "POST",
          body: JSON.stringify({
            operationId: item.operationId,
            ...item.payload,
          }),
        });
      }

      await deleteSyncOperation(item.operationId);
      syncedCount += 1;
    } catch (err) {
      failedCount += 1;
      const msg = err instanceof Error ? err.message : "Synchronization failed";
      errors.push(msg);

      // Exponential backoff: 15s, 30s, 60s, 120s, max 10m
      const attempts = item.attempts + 1;
      const backoffMs = Math.min(10 * 60_000, 15_000 * Math.pow(2, attempts - 1));
      const { enqueueSyncOperation } = await import("@/lib/offline/db");
      await enqueueSyncOperation({
        ...item,
        attempts,
        lastAttemptAt: new Date().toISOString(),
        nextRetryAt: new Date(Date.now() + backoffMs).toISOString(),
        status: "failed",
        lastError: msg,
      });
    }
  }

  return { syncedCount, failedCount, errors };
}

export async function synchronizeQuestionBank(params: {
  userId: string;
  selectedSubjectIds?: string[] | null;
  onProgress?: (state: SyncProgressState) => void;
}): Promise<SyncProgressState> {
  const { userId, selectedSubjectIds, onProgress } = params;

  const existing = activeSyncs.get(userId);
  if (existing) {
    return existing;
  }

  const runPromise = (async (): Promise<SyncProgressState> => {
    const state = makeInitialProgress();
    const emit = () => onProgress?.({ ...state, subjectProgress: { ...state.subjectProgress } });

    emit();

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      state.phase = "error";
      state.message = "You are offline. Connect to the internet to synchronize questions.";
      state.error = state.message;
      emit();
      return state;
    }

    try {
      // Request persistent storage best-effort
      void requestPersistentStorage();

      state.phase = "checking";
      state.message = "Checking available questions...";
      emit();

      const prefs = await getOfflinePreferences(userId);
      const effectiveSubjects =
        selectedSubjectIds !== undefined ? selectedSubjectIds : prefs.selectedSubjectIds;

      const diff = await computeManifestDiff(userId, effectiveSubjects);
      const toDownload = [...diff.newSets, ...diff.updatedSets];

      // Always save latest subjects & topics metadata
      await saveSubjectsAndTopics(userId, diff.manifest.subjects, diff.manifest.topics);

      // Mark withdrawn sets locally without deleting active sessions
      for (const withdrawn of diff.withdrawnLocalKeys) {
        await markQuestionSetWithdrawn(userId, withdrawn.kind, withdrawn.id);
      }

      // Initialize per-subject progress counters
      const allEligible = diff.manifest.questionSets.filter(
        (s) =>
          s.offlinePolicy !== "disabled" &&
          !s.isWithdrawn &&
          (!effectiveSubjects ||
            effectiveSubjects.length === 0 ||
            effectiveSubjects.includes(s.subjectId))
      );

      for (const setItem of allEligible) {
        const sp = state.subjectProgress[setItem.subjectId] ?? {
          subjectId: setItem.subjectId,
          subjectTitle: setItem.subjectTitle,
          downloadedQuestions: 0,
          totalQuestions: 0,
        };
        sp.totalQuestions += setItem.questionCount;
        // Count already up-to-date sets as downloaded
        if (diff.unchangedSets.some((u) => u.id === setItem.id && u.kind === setItem.kind)) {
          sp.downloadedQuestions += setItem.questionCount;
          state.overallDownloadedQuestions += setItem.questionCount;
        }
        state.overallTotalQuestions += setItem.questionCount;
        state.subjectProgress[setItem.subjectId] = sp;
      }

      // Check available storage before downloading
      if (toDownload.length > 0) {
        const space = await hasEnoughSpaceForDownload(userId, diff.estimatedDownloadBytes);
        if (!space.ok) {
          state.phase = "error";
          state.message =
            "Insufficient device storage for this download. Remove optional cached subjects in Storage Settings and try again.";
          state.error = state.message;
          emit();
          return state;
        }
      }

      const ackItems: Array<{
        setId: string;
        kind: QuestionSetKind;
        version: number;
        questionCount: number;
      }> = [];

      // Download changed/new sets in chunks
      for (const setItem of toDownload) {
        state.phase = "downloading";
        state.currentSubjectTitle = setItem.subjectTitle;
        state.message = `Downloading ${setItem.subjectTitle}...`;
        emit();

        let cursor: number | null = 0;
        const collectedQuestions: Omit<OfflineQuestionRecord, "key" | "userId">[] = [];
        let latestMeta: SetChunkResponse | null = null;

        while (cursor !== null) {
          const chunk: SetChunkResponse = await apiFetch<SetChunkResponse>(
            `/api/sync/sets/${encodeURIComponent(setItem.id)}?kind=${setItem.kind}&cursor=${cursor}&limit=50`,
            { method: "GET" }
          );
          latestMeta = chunk;

          for (const q of chunk.questions) {
            if (!isValidSanitizedQuestion(q)) {
              throw new Error(`Invalid question payload received for ${setItem.title}.`);
            }
            collectedQuestions.push({
              id: q.id,
              setId: setItem.id,
              kind: setItem.kind,
              subjectId: chunk.subjectId,
              topicId: chunk.topicId,
              questionType: q.question_type,
              promptMarkdown: q.prompt_markdown,
              difficulty: q.difficulty,
              marks: q.marks,
              displayOrder: q.display_order,
              options: q.options,
              images: q.images,
              requiresUnit: q.requires_unit,
              maxLength: q.max_length,
              allocatedSeconds: q.allocated_seconds,
              essayConstraints: q.essay_constraints,
              offlineCheck: q.offline_check
                ? {
                    salt: q.offline_check.salt,
                    digests: q.offline_check.digests,
                    caseSensitive: q.offline_check.case_sensitive,
                  }
                : undefined,
              version: chunk.version,
              isWithdrawn: false,
            });
          }

          cursor = chunk.nextCursor;
        }

        // Download deduplicated question images if enabled
        if (prefs.downloadImagesOnSync) {
          for (const q of collectedQuestions) {
            for (const img of q.images) {
              const existingImg = await getMediaAsset(userId, img.id);
              if (existingImg) continue;
              try {
                const res = await fetch(img.public_url, { credentials: "same-origin" });
                if (res.ok) {
                  const blob = await res.blob();
                  await saveMediaAsset(userId, {
                    imageId: img.id,
                    setId: setItem.id,
                    mimeType: blob.type || "image/png",
                    byteSize: blob.size,
                    blob,
                    downloadedAt: new Date().toISOString(),
                  });
                }
              } catch {
                // Non-fatal: individual image failure should not abort question text sync
              }
            }
          }
        }

        state.phase = "saving";
        state.message = `Saving ${setItem.subjectTitle} questions to device...`;
        emit();

        await saveQuestionSetBundle({
          userId,
          questionSet: {
            id: setItem.id,
            kind: setItem.kind,
            subjectId: latestMeta?.subjectId ?? setItem.subjectId,
            topicId: latestMeta?.topicId ?? setItem.topicId,
            title: setItem.title,
            description: setItem.description,
            version: latestMeta?.version ?? setItem.version,
            contentChecksum: latestMeta?.contentChecksum ?? setItem.contentChecksum,
            questionCount: collectedQuestions.length,
            estimatedBytes: setItem.estimatedBytes,
            offlinePolicy: latestMeta?.offlinePolicy ?? setItem.offlinePolicy,
            downloadedAt: new Date().toISOString(),
            updatedAt: setItem.updatedAt,
            syncStatus: "synced",
            isWithdrawn: false,
          },
          questions: collectedQuestions,
        });

        const sp = state.subjectProgress[setItem.subjectId];
        if (sp) {
          sp.downloadedQuestions += collectedQuestions.length;
        }
        state.overallDownloadedQuestions += collectedQuestions.length;
        state.updatedSetsCount += 1;
        ackItems.push({
          setId: setItem.id,
          kind: setItem.kind,
          version: latestMeta?.version ?? setItem.version,
          questionCount: collectedQuestions.length,
        });
        emit();
      }

      // Acknowledge synced versions to server
      if (ackItems.length > 0) {
        state.phase = "verifying";
        state.message = "Verifying downloaded content...";
        emit();
        await apiFetch("/api/sync/ack", {
          method: "POST",
          body: JSON.stringify({ items: ackItems }),
        }).catch(() => {});
      }

      // Flush any pending offline activity
      state.phase = "syncing_activity";
      state.message = "Synchronizing local practice activity...";
      emit();
      await flushSyncQueue(userId);

      // Warm offline student routes (including unlocked topic assessment routes) in Service Worker
      const unlockedTopicRoutes = diff.manifest.topics
        .filter((t) => t.permanentlyUnlocked)
        .map((t) => `/topics/${t.id}/assess`);
      void warmStudentShellRoutes(unlockedTopicRoutes);

      const nowIso = new Date().toISOString();
      const prevMeta = await getSyncMeta(userId);
      await saveSyncMeta({
        ...prevMeta,
        userId,
        lastSyncAt: nowIso,
        lastManifestCheckAt: nowIso,
        lastKnownUpdatesCount: 0,
      });

      state.phase = "completed";
      state.currentSubjectTitle = null;
      state.message =
        "All available questions have been synchronized successfully. You can now access your downloaded questions offline.";
      emit();
      return state;
    } catch (err) {
      state.phase = "error";
      state.error = err instanceof Error ? err.message : "Synchronization failed.";
      state.message = `Synchronization paused: ${state.error}. Your previously downloaded questions remain available.`;
      emit();
      // Register background sync for retry when connectivity stabilizes
      void requestSwBackgroundSync();
      return state;
    } finally {
      activeSyncs.delete(userId);
    }
  })();

  activeSyncs.set(userId, runPromise);
  return runPromise;
}
