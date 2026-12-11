"use client";

import React, { useState } from "react";
import { Download, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "@/components/pwa/usePwaInstall";

export function WelcomeInstallBanner() {
  const { ready, isInstalled, dismissed, canPromptNatively, triggerInstall, dismiss } =
    usePwaInstall();
  const [showManualHint, setShowManualHint] = useState(false);

  if (!ready || isInstalled || dismissed) {
    return null;
  }

  const isIos =
    typeof window !== "undefined" &&
    /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  async function handleInstallClick() {
    if (canPromptNatively) {
      const outcome = await triggerInstall();
      if (outcome !== "unavailable") return;
    }
    setShowManualHint((prev) => !prev);
  }

  return (
    <div
      role="region"
      aria-label="Install Praevail app"
      className="border-b border-primary/20 bg-accent/80 backdrop-blur-sm"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 px-4 py-2 text-xs sm:px-6">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <Smartphone className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-foreground truncate">
              Install the Praevail app
            </p>
            <p className="hidden sm:block text-[11px] text-muted-foreground">
              Add to your home screen for instant launch and a full-screen study experience.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button size="sm" onClick={handleInstallClick} className="h-8 px-3 text-xs">
            <Download className="h-3.5 w-3.5" />
            Install App
          </Button>
          <button
            type="button"
            aria-label="Dismiss install banner"
            onClick={dismiss}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {showManualHint && (
          <p className="w-full text-[11px] text-muted-foreground pt-0.5">
            {isIos
              ? 'On iPhone or iPad, tap the Share button in Safari and select "Add to Home Screen".'
              : "To install, click the Install icon in your browser's address bar or open the browser menu and select Install app."}
          </p>
        )}
      </div>
    </div>
  );
}
