"use client";

export async function clearSwUserCaches(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({ type: "CLEAR_USER_CACHE" });
  } catch {
    // Ignore when SW is unavailable
  }
}

export async function warmStudentShellRoutes(topicRoutes: string[] = []): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (!navigator.onLine) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({ type: "WARM_STUDENT_ROUTES", topicRoutes });
  } catch {
    // Ignore when SW is unavailable
  }
}

export async function requestSwBackgroundSync(tag = "praevail-sync"): Promise<boolean> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return false;
  try {
    const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    if (reg.sync && typeof reg.sync.register === "function") {
      await reg.sync.register(tag);
      return true;
    }
  } catch {
    // Background Sync API not supported or permission denied; foreground fallback handles sync
  }
  return false;
}
