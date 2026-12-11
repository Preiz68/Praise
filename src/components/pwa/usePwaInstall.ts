"use client";

import { useEffect, useState } from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "praevail_pwa_install_dismissed";

let cachedPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let initialized = false;

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function initGlobalListeners() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  window.addEventListener("beforeinstallprompt", (e: Event) => {
    e.preventDefault();
    cachedPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener("appinstalled", () => {
    cachedPrompt = null;
    notifyListeners();
  });
}

function detectInstalled(): boolean {
  if (typeof window === "undefined") return true;
  const standaloneMedia = window.matchMedia?.("(display-mode: standalone)")?.matches ?? false;
  const iosStandalone =
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return standaloneMedia || iosStandalone;
}

export function usePwaInstall() {
  const [ready, setReady] = useState(false);
  const [isInstalled, setIsInstalled] = useState(true);
  const [dismissed, setDismissed] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    initGlobalListeners();

    const sync = () => {
      setIsInstalled(detectInstalled());
      setDismissed(window.localStorage.getItem(DISMISS_KEY) === "1");
      setInstallPrompt(cachedPrompt);
      setReady(true);
    };

    sync();
    listeners.add(sync);

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const onMediaChange = () => sync();
    mediaQuery?.addEventListener?.("change", onMediaChange);

    return () => {
      listeners.delete(sync);
      mediaQuery?.removeEventListener?.("change", onMediaChange);
    };
  }, []);

  async function triggerInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
    if (!installPrompt) return "unavailable";
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      cachedPrompt = null;
      setInstallPrompt(null);
      setIsInstalled(true);
      notifyListeners();
    }
    return choice.outcome;
  }

  function dismiss() {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(DISMISS_KEY, "1");
    }
    setDismissed(true);
    notifyListeners();
  }

  return {
    ready,
    isInstalled,
    dismissed,
    canPromptNatively: Boolean(installPrompt),
    triggerInstall,
    dismiss,
  };
}
