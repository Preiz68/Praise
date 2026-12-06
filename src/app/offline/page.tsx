"use client";

import React from "react";
import { WifiOff, RefreshCw } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function OfflinePage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-muted-foreground">
            <WifiOff className="h-6 w-6" />
          </div>
          <CardTitle>You are offline</CardTitle>
          <CardDescription>
            MasteryGate verifies all assessment answers and progression directly with the server.
            Reconnect to continue your session safely.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button className="w-full" onClick={() => window.location.reload()}>
            <RefreshCw className="h-4 w-4" />
            Retry Connection
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
