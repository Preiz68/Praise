"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Triggers a lightweight RSC refresh when the user returns to the tab or window,
 * keeping dashboard stats and activity history up to date without manual reloads.
 */
export function DashboardFocusRefresher() {
  const router = useRouter();
  const lastRefreshRef = useRef(0);

  useEffect(() => {
    const refreshIfStale = () => {
      const now = Date.now();
      if (now - lastRefreshRef.current < 2_500) return;
      lastRefreshRef.current = now;
      router.refresh();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshIfStale();
      }
    };

    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("focus", refreshIfStale);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [router]);

  return null;
}
