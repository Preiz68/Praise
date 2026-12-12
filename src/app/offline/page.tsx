"use client";

import React from "react";
import Link from "next/link";
import { WifiOff, RefreshCw, HardDriveDownload } from "lucide-react";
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
            Formal exams and uncached pages require an internet connection. You can still practise
            your downloaded questions offline.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          <Button className="w-full" asChild>
            <Link href="/practice">
              <HardDriveDownload className="h-4 w-4" />
              Open Offline Practice
            </Link>
          </Button>
          <Button variant="outline" className="w-full" onClick={() => window.location.reload()}>
            <RefreshCw className="h-4 w-4" />
            Retry Connection
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
