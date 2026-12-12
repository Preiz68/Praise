"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "@/components/pwa/usePwaInstall";

function isActiveHighStakesRoute(pathname: string): boolean {
  if (pathname.startsWith("/topics/") && pathname.endsWith("/assess")) return true;
  if (pathname.startsWith("/arena/battles/")) return true;
  return false;
}

export function PwaRegistrar() {
  const pathname = usePathname();
  const { ready, isInstalled, dismissed, canPromptNatively, triggerInstall, dismiss } =
    usePwaInstall();
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  useEffect(() => {
    let cleanupVisibility: (() => void) | undefined;
    let cleanupController: (() => void) | undefined;
    let cleanupMessage: (() => void) | undefined;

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

      const onSwMessage = (event: MessageEvent) => {
        if (event.data && event.data.type === "BACKGROUND_SYNC_TRIGGER") {
          window.dispatchEvent(new CustomEvent("praevail:background-sync"));
        }
      };
      navigator.serviceWorker.addEventListener("message", onSwMessage);
      cleanupMessage = () =>
        navigator.serviceWorker.removeEventListener("message", onSwMessage);

      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((registration) => {
          if (registration.waiting) {
            setWaitingWorker(registration.waiting);
          }

          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (
                installing.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                setWaitingWorker(installing);
                setUpdateDismissed(false);
              }
            });
          });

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
      cleanupMessage?.();
    };
  }, []);

  const inAssessment = isActiveHighStakesRoute(pathname);
  const showUpdateBanner = Boolean(waitingWorker) && !updateDismissed && !inAssessment;
  const showInstallBanner =
    !showUpdateBanner &&
    pathname !== "/" &&
    ready &&
    !isInstalled &&
    !dismissed &&
    canPromptNatively;

  if (showUpdateBanner && waitingWorker) {
    return (
      <div className="fixed bottom-20 right-4 z-50 flex items-center gap-3 rounded-xl border border-primary/30 bg-card p-3 shadow-lg lg:bottom-4">
        <div className="text-xs">
          <p className="font-semibold text-foreground">App update ready</p>
          <p className="text-muted-foreground">Refresh to apply the latest offline improvements</p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            waitingWorker.postMessage({ type: "SKIP_WAITING" });
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Update
        </Button>
        <button
          type="button"
          aria-label="Dismiss update prompt"
          onClick={() => setUpdateDismissed(true)}
          className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (!showInstallBanner) {
    return null;
  }

  return (
    <div className="fixed bottom-20 right-4 z-50 flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-lg lg:bottom-4">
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
