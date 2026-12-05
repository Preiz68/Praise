"use client";

import { useEffect, useRef } from "react";

interface UseActiveHeartbeatOptions {
  enabled: boolean;
  subjectId?: string | null;
  topicId?: string | null;
  attemptId?: string | null;
  practiceAttemptId?: string | null;
  intervalMs?: number;
  inactivityLimitMs?: number;
}

/**
 * Tracks active study time by sending heartbeats only when the browser tab is visible
 * and user input occurred within the inactivity window. Server enforces timestamp delta capping.
 */
export function useActiveHeartbeat({
  enabled,
  subjectId = null,
  topicId = null,
  attemptId = null,
  practiceAttemptId = null,
  intervalMs = 15_000,
  inactivityLimitMs = 60_000,
}: UseActiveHeartbeatOptions) {
  const lastActivityRef = useRef<number>(0);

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
        }),
        keepalive: true,
      }).catch(() => {});
    };

    // Initial ping on mount
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, intervalMs);

    return () => {
      window.clearInterval(timer);
      events.forEach((evt) => window.removeEventListener(evt, markActive));
    };
  }, [enabled, subjectId, topicId, attemptId, practiceAttemptId, intervalMs, inactivityLimitMs]);
}
