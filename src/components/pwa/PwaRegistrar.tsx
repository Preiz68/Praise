"use client";

import React, { useEffect } from "react";
import { usePathname } from "next/navigation";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "@/components/pwa/usePwaInstall";

export function PwaRegistrar() {
  const pathname = usePathname();
  const { ready, isInstalled, dismissed, canPromptNatively, triggerInstall, dismiss } =
    usePwaInstall();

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

    return () => {
      cleanupVisibility?.();
      cleanupController?.();
    };
  }, []);

  if (pathname === "/" || !ready || isInstalled || dismissed || !canPromptNatively) {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-lg">
      <div className="text-xs">
        <p className="font-semibold text-foreground">Install Praevail</p>
        <p className="text-muted-foreground">Quick home-screen access on mobile &amp; desktop</p>
      </div>
      <Button size="sm" onClick={() => void triggerInstall()}>
        <Download className="h-3.5 w-3.5" />
        Install
      </Button>
      <button
        type="button"
        aria-label="Dismiss install prompt"
        onClick={dismiss}
        className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
