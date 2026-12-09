"use client";

import { useEffect, useRef, useState } from "react";

export const QUIZ_INACTIVITY_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes
const WARNING_WINDOW_SECONDS = 30;

export function computeInactivityState(elapsedMs: number, timeoutMs = QUIZ_INACTIVITY_TIMEOUT_MS) {
  const secondsRemaining = Math.max(0, Math.ceil((timeoutMs - elapsedMs) / 1000));
  return {
    secondsRemaining,
    timedOut: elapsedMs >= timeoutMs,
    showWarning: secondsRemaining > 0 && secondsRemaining <= WARNING_WINDOW_SECONDS,
  };
}

interface UseInactivityTimeoutOptions {
  enabled: boolean;
  timeoutMs?: number;
  onTimeout: () => void;
}

/**
 * Tracks user interaction on the page and triggers `onTimeout` after `timeoutMs`
 * (default 3 minutes) of continuous inactivity.
 */
export function useInactivityTimeout({
  enabled,
  timeoutMs = QUIZ_INACTIVITY_TIMEOUT_MS,
  onTimeout,
}: UseInactivityTimeoutOptions) {
  const lastActivityRef = useRef<number>(0);
  const triggeredRef = useRef<boolean>(false);
  const onTimeoutRef = useRef(onTimeout);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(Math.ceil(timeoutMs / 1000));

  useEffect(() => {
    onTimeoutRef.current = onTimeout;
  }, [onTimeout]);

  useEffect(() => {
    if (!enabled) {
      triggeredRef.current = false;
      return;
    }

    lastActivityRef.current = Date.now();
    triggeredRef.current = false;

    const recordActivity = () => {
      if (triggeredRef.current) return;
      lastActivityRef.current = Date.now();
    };

    const events: (keyof WindowEventMap)[] = [
      "pointerdown",
      "keydown",
      "mousemove",
      "scroll",
      "touchstart",
    ];
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true });
    }
    window.addEventListener("input", recordActivity, true);
    window.addEventListener("change", recordActivity, true);

    const intervalId = window.setInterval(() => {
      if (triggeredRef.current) return;
      const elapsedMs = Date.now() - lastActivityRef.current;
      const remSec = Math.max(0, Math.ceil((timeoutMs - elapsedMs) / 1000));
      setSecondsRemaining(remSec);

      if (elapsedMs >= timeoutMs) {
        triggeredRef.current = true;
        onTimeoutRef.current();
      }
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity);
      }
      window.removeEventListener("input", recordActivity, true);
      window.removeEventListener("change", recordActivity, true);
    };
  }, [enabled, timeoutMs]);

  return {
    secondsRemaining,
    showInactivityWarning: enabled && secondsRemaining > 0 && secondsRemaining <= WARNING_WINDOW_SECONDS,
  };
}
