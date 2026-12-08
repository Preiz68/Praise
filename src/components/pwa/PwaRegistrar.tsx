"use client";

import React, { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "praevail_pwa_install_dismissed";

export function PwaRegistrar() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    let cleanupVisibility: (() => void) | undefined;
    let cleanupController: (() => void) | undefined;

    if ("serviceWorker" in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloading = false;

      const onControllerChange = () => {
        if (!hadController || reloading) return;
        reloading = true;
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      cleanupController = () =>
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);

      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((registration) => {
          void registration.update().catch(() => {});

          const checkForUpdates = () => {
            if (document.visibilityState === "visible") {
              void registration.update().catch(() => {});
            }
          };
          document.addEventListener("visibilitychange", checkForUpdates);
          cleanupVisibility = () =>
            document.removeEventListener("visibilitychange", checkForUpdates);
        })
        .catch(() => {});
    }

    const wasDismissed = window.localStorage.getItem(DISMISS_KEY) === "1";

    const handler = (e: Event) => {
      e.preventDefault();
      if (!wasDismissed) {
        setInstallPrompt(e as BeforeInstallPromptEvent);
        setDismissed(false);
      }
    };

    window.addEventListener("beforeinstallprompt", handler);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      cleanupVisibility?.();
      cleanupController?.();
    };
  }, []);

  async function handleInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
      setDismissed(true);
    }
  }

  function handleDismiss() {
    window.localStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  }

  if (dismissed || !installPrompt) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-lg">
      <div className="text-xs">
        <p className="font-semibold text-foreground">Install Praevail</p>
        <p className="text-muted-foreground">Quick home-screen access on mobile &amp; desktop</p>
      </div>
      <Button size="sm" onClick={handleInstall}>
        <Download className="h-3.5 w-3.5" />
        Install
      </Button>
      <button
        type="button"
        aria-label="Dismiss install prompt"
        onClick={handleDismiss}
        className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
