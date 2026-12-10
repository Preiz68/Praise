"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/http/client";
import type { AssessmentSecurityConfig } from "@/modules/assessment-security/config";

export type PendingExitIntent =
  | { type: "reload" }
  | { type: "navigate"; href: string }
  | { type: "exit" };

interface UseAssessmentSecurityOptions {
  enabled: boolean;
  attemptId: string | null;
  assessmentId: string;
  sessionId: string | null;
  securityConfig: AssessmentSecurityConfig;
  onTerminated: (reason: string) => void;
  onPendingExitIntent: (intent: PendingExitIntent) => void;
}

export function isFullscreenSupported(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.fullscreenEnabled && typeof document.documentElement?.requestFullscreen === "function"
  );
}

export async function tryEnterFullscreen(): Promise<boolean> {
  if (!isFullscreenSupported()) return false;
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }
    return true;
  } catch {
    return false;
  }
}

export async function tryExitFullscreen(): Promise<void> {
  if (typeof document === "undefined" || !document.fullscreenElement) return;
  try {
    await document.exitFullscreen();
  } catch {
    // Ignore fullscreen exit errors
  }
}

function sendTerminationBeaconOrFetch(
  attemptId: string,
  reason: "APP_OR_TAB_EXIT" | "FULLSCREEN_EXIT",
  sessionId: string | null
) {
  const url = `/api/assessments/${attemptId}/terminate`;
  const body = JSON.stringify({
    reason,
    ...(sessionId ? { sessionId } : {}),
  });

  let beaconSent = false;
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    try {
      const blob = new Blob([body], { type: "application/json" });
      beaconSent = navigator.sendBeacon(url, blob);
    } catch {
      beaconSent = false;
    }
  }

  if (!beaconSent) {
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  }
}

export function useAssessmentSecurity({
  enabled,
  attemptId,
  assessmentId,
  sessionId,
  securityConfig,
  onTerminated,
  onPendingExitIntent,
}: UseAssessmentSecurityOptions) {
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== "undefined" ? Boolean(document.fullscreenElement) : false
  );

  const terminatedRef = useRef(false);
  const suppressingExitRef = useRef(false);
  const wasFullscreenRef = useRef(false);
  const graceTimerRef = useRef<number | null>(null);

  const onTerminatedRef = useRef(onTerminated);
  const onPendingExitRef = useRef(onPendingExitIntent);

  useEffect(() => {
    onTerminatedRef.current = onTerminated;
  }, [onTerminated]);

  useEffect(() => {
    onPendingExitRef.current = onPendingExitIntent;
  }, [onPendingExitIntent]);

  const logIntegrityEvent = useCallback(
    (
      eventType:
        | "NAVIGATION_ATTEMPT"
        | "CONNECTION_LOST"
        | "CONNECTION_RESTORED"
        | "DISPLAY_CAPTURE_DETECTED"
        | "FULLSCREEN_EXIT",
      metadata?: Record<string, string | number | boolean | null>
    ) => {
      if (!attemptId) return;
      apiFetch(`/api/assessments/${attemptId}/events`, {
        method: "POST",
        body: JSON.stringify({
          assessmentId,
          ...(sessionId ? { sessionId } : {}),
          eventType,
          metadata: metadata ?? {},
        }),
      }).catch(() => {});
    },
    [attemptId, assessmentId, sessionId]
  );

  const suppressNextExitDetection = useCallback(() => {
    suppressingExitRef.current = true;
    if (graceTimerRef.current !== null) {
      window.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled || !attemptId) {
      terminatedRef.current = false;
      suppressingExitRef.current = false;
      if (graceTimerRef.current !== null) {
        window.clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
      return;
    }

    terminatedRef.current = false;
    wasFullscreenRef.current = Boolean(document.fullscreenElement);
    setIsFullscreen(wasFullscreenRef.current);

    const triggerStrictTermination = (reason: "APP_OR_TAB_EXIT" | "FULLSCREEN_EXIT") => {
      if (terminatedRef.current || suppressingExitRef.current) return;
      terminatedRef.current = true;
      sendTerminationBeaconOrFetch(attemptId, reason, sessionId);
      onTerminatedRef.current(reason);
    };

    // 1. Strict Page Visibility monitoring (NOT window.blur, NOT beforeunload)
    const handleVisibilityChange = () => {
      if (terminatedRef.current || suppressingExitRef.current) return;

      if (document.visibilityState === "hidden") {
        if (!securityConfig.strictExitTermination) return;
        const graceMs = Math.max(0, securityConfig.exitGracePeriodSeconds) * 1000;
        if (graceMs === 0) {
          triggerStrictTermination("APP_OR_TAB_EXIT");
        } else if (graceTimerRef.current === null) {
          graceTimerRef.current = window.setTimeout(() => {
            graceTimerRef.current = null;
            if (document.visibilityState === "hidden") {
              triggerStrictTermination("APP_OR_TAB_EXIT");
            }
          }, graceMs);
        }
      } else if (document.visibilityState === "visible" && graceTimerRef.current !== null) {
        window.clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
    };

    // 2. Fullscreen monitoring
    const handleFullscreenChange = () => {
      const nowFs = Boolean(document.fullscreenElement);
      setIsFullscreen(nowFs);
      if (nowFs) {
        wasFullscreenRef.current = true;
        return;
      }
      if (wasFullscreenRef.current && !terminatedRef.current && !suppressingExitRef.current) {
        if (securityConfig.terminateOnFullscreenExit) {
          triggerStrictTermination("FULLSCREEN_EXIT");
        } else {
          logIntegrityEvent("FULLSCREEN_EXIT", { terminated: false });
        }
      }
    };

    // 3. Intercept reload shortcuts (F5, Ctrl+R, Cmd+R) & Copy/Print shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "F5" || (mod && key === "r")) {
        e.preventDefault();
        logIntegrityEvent("NAVIGATION_ATTEMPT", { kind: "keyboard_refresh" });
        onPendingExitRef.current({ type: "reload" });
        return;
      }

      if (mod && key === "p") {
        e.preventDefault();
        return;
      }

      if (mod && (key === "c" || key === "x")) {
        const target = e.target as HTMLElement | null;
        const isEditable =
          target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.isContentEditable;
        if (!isEditable) {
          e.preventDefault();
        }
      }
    };

    // 4. Native browser confirmation for browser-controlled close/reload (never auto-terminates)
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (terminatedRef.current || suppressingExitRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };

    // 5. Connectivity monitoring
    const handleOffline = () => {
      setIsOffline(true);
      logIntegrityEvent("CONNECTION_LOST");
    };
    const handleOnline = () => {
      setIsOffline(false);
      logIntegrityEvent("CONNECTION_RESTORED");
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      if (graceTimerRef.current !== null) {
        window.clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [
    enabled,
    attemptId,
    sessionId,
    securityConfig.strictExitTermination,
    securityConfig.exitGracePeriodSeconds,
    securityConfig.terminateOnFullscreenExit,
    logIntegrityEvent,
  ]);

  return {
    isOffline,
    isFullscreen,
    suppressNextExitDetection,
    logIntegrityEvent,
  };
}
