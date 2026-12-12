"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  checkManifestForUpdates,
  flushSyncQueue,
  synchronizeQuestionBank,
} from "@/lib/offline/sync-engine";
import { getOfflinePreferences } from "@/lib/offline/db";

interface OfflineSyncCoordinatorProps {
  userId?: string;
  role: "student" | "admin";
}

function isBusyInAssessmentOrPractice(pathname: string): boolean {
  if (pathname.startsWith("/topics/") && pathname.endsWith("/assess")) return true;
  if (pathname.startsWith("/arena/battles/")) return true;
  if (
    typeof window !== "undefined" &&
    window.sessionStorage.getItem("praevail_active_practice_session") === "1"
  ) {
    return true;
  }
  return false;
}

export function OfflineSyncCoordinator({ userId, role }: OfflineSyncCoordinatorProps) {
  const pathname = usePathname();

  useEffect(() => {
    if (role !== "student" || !userId) return;
    let cancelled = false;

    async function runForegroundCheck(forceCheck = false) {
      if (cancelled || typeof navigator === "undefined" || !navigator.onLine) return;
      if (isBusyInAssessmentOrPractice(pathname)) return;

      try {
        await flushSyncQueue(userId!);
        const prefs = await getOfflinePreferences(userId!);
        const { pendingUpdatesCount } = await checkManifestForUpdates(userId!, {
          force: forceCheck,
        });

        if (pendingUpdatesCount > 0 && prefs.autoSyncOnOpen && !cancelled) {
          await synchronizeQuestionBank({ userId: userId! });
          window.dispatchEvent(new CustomEvent("praevail:sync-updated"));
        }
      } catch {
        // Non-fatal: background check will retry on next foreground/online event
      }
    }

    void runForegroundCheck(false);

    const onOnline = () => void runForegroundCheck(true);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void runForegroundCheck(false);
      }
    };
    const onSwSync = () => void runForegroundCheck(true);

    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("praevail:background-sync", onSwSync);

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("praevail:background-sync", onSwSync);
    };
  }, [userId, role, pathname]);

  return null;
}
