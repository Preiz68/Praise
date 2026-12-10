"use client";

import { useEffect, useRef } from "react";

interface UseActiveHeartbeatOptions {
  enabled: boolean;
  subjectId?: string | null;
  topicId?: string | null;
  attemptId?: string | null;
  practiceAttemptId?: string | null;
  sessionId?: string | null;
  intervalMs?: number;
  inactivityLimitMs?: number;
  onServerTerminated?: (reason: string | null) => void;
}

/**
 * Tracks active study time by sending heartbeats only when the browser tab is visible
 * and user input occurred within the inactivity window. Server enforces timestamp delta capping
 * and session heartbeat lease expiry.
 */
export function useActiveHeartbeat({
  enabled,
  subjectId = null,
  topicId = null,
  attemptId = null,
  practiceAttemptId = null,
  sessionId = null,
  intervalMs = 15_000,
  inactivityLimitMs = 60_000,
  onServerTerminated,
}: UseActiveHeartbeatOptions) {
  const lastActivityRef = useRef<number>(0);
  const onTerminatedRef = useRef(onServerTerminated);

  useEffect(() => {
    onTerminatedRef.current = onServerTerminated;
  }, [onServerTerminated]);

  useEffect(() => {
    if (!enabled) return;
    lastActivityRef.current = Date.now();

    const markActive = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ["mousedown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const sendHeartbeat = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastActivityRef.current > inactivityLimitMs) return;

      fetch("/api/activity/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId,
          topicId,
          attemptId,
          practiceAttemptId,
          sessionId,
        }),
        keepalive: true,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as
            | { terminated?: boolean; reason?: string | null }
            | null;
          if (data?.terminated) {
            onTerminatedRef.current?.(data.reason ?? null);
          }
        })
        .catch(() => {});
    };

    // Initial ping on mount
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, intervalMs);

    return () => {
      window.clearInterval(timer);
      events.forEach((evt) => window.removeEventListener(evt, markActive));
    };
  }, [
    enabled,
    subjectId,
    topicId,
    attemptId,
    practiceAttemptId,
    sessionId,
    intervalMs,
    inactivityLimitMs,
  ]);
}
