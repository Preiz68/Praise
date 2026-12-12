"use client";

import React from "react";
import { AlertTriangle, HardDriveDownload, RefreshCw, WifiOff } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { isOffline } = useOnlineStatus();

  if (isOffline) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <Card className="w-full max-w-md text-center">
          <CardHeader>
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-warning">
              <WifiOff className="h-6 w-6" />
            </div>
            <CardTitle>You are offline</CardTitle>
            <CardDescription>
              This page requires an internet connection or has not been cached on your device yet.
              You can still practise your downloaded questions offline.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <Button
              className="w-full"
              onClick={() => {
                window.location.assign("/practice");
              }}
            >
              <HardDriveDownload className="h-4 w-4" />
              Open Offline Practice
            </Button>
            <Button variant="outline" className="w-full" onClick={() => reset()}>
              <RefreshCw className="h-4 w-4" />
              Try Again
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-destructive">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <CardTitle>Something went wrong</CardTitle>
          <CardDescription>
            A server error occurred while loading this page. Check your deployment environment
            variables and Firestore configuration, then try again.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {error.digest && (
            <p className="text-xs font-mono text-muted-foreground">Digest: {error.digest}</p>
          )}
          <Button className="w-full" onClick={() => reset()}>
            <RefreshCw className="h-4 w-4" />
            Try Again
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
