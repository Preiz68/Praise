"use client";

import { useEffect, useRef } from "react";

interface UseQuizLeaveGuardOptions {
  enabled: boolean;
  onLeaveDetected: () => void;
}

/**
 * Immediately detects when the student leaves the active quiz interface
 * (tab switch, window blur, or page hide) and invokes `onLeaveDetected`
 * so the UI can ask whether to terminate or continue.
 */
export function useQuizLeaveGuard({ enabled, onLeaveDetected }: UseQuizLeaveGuardOptions) {
  const callbackRef = useRef(onLeaveDetected);

  useEffect(() => {
    callbackRef.current = onLeaveDetected;
  }, [onLeaveDetected]);

  useEffect(() => {
    if (!enabled) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        callbackRef.current();
      }
    };

    const handleWindowBlur = () => {
      callbackRef.current();
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [enabled]);
}
