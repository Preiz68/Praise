"use client";

import React, { useState } from "react";
import { Download, Smartphone } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "@/components/pwa/usePwaInstall";

export function DashboardInstallButton() {
  const { ready, isInstalled, canPromptNatively, triggerInstall } = usePwaInstall();
  const [helpOpen, setHelpOpen] = useState(false);

  if (!ready || isInstalled) {
    return null;
  }

  const isIos =
    typeof window !== "undefined" && /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  async function handleClick() {
    if (canPromptNatively) {
      const outcome = await triggerInstall();
      if (outcome !== "unavailable") return;
    }
    setHelpOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 cursor-pointer"
        title="Install Praevail app on your device"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Install App</span>
      </button>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-primary" />
              Install Praevail App
            </DialogTitle>
            <DialogDescription>
              Add Praevail to your home screen or desktop for faster launch and full-screen study.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm text-muted-foreground">
            {isIos ? (
              <p>
                On iPhone or iPad, tap the <strong className="text-foreground">Share</strong>{" "}
                button in Safari and select{" "}
                <strong className="text-foreground">Add to Home Screen</strong>.
              </p>
            ) : (
              <p>
                Click the <strong className="text-foreground">Install</strong> icon in your
                browser&apos;s address bar, or open the browser menu and select{" "}
                <strong className="text-foreground">Install app</strong>.
              </p>
            )}
            <div className="flex justify-end pt-1">
              <Button size="sm" onClick={() => setHelpOpen(false)}>
                Got it
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
