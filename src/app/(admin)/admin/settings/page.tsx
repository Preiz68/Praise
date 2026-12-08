"use client";

import React, { useMemo, useState } from "react";
import { Save, Loader2, ShieldCheck, Lock, CheckCircle2, Clock } from "lucide-react";
import {
  DEFAULT_DIFFICULTY_TIMINGS,
  DIFFICULTY_LABELS,
  DIFFICULTY_LEVELS,
  type DifficultyTimingsMap,
} from "@/lib/timing/difficulty";
import {
  useAdminSettingsQuery,
  useUpdateAdminSettingsMutation,
} from "@/hooks/queries/usePlatformQueries";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export default function AdminSettingsPage() {
  const { data, isLoading, isError, error } = useAdminSettingsQuery();
  const updateSettings = useUpdateAdminSettingsMutation();

  const serverDefaults = useMemo(() => {
    let cap = 45;
    let timeout = 60;
    let timings: DifficultyTimingsMap = { ...DEFAULT_DIFFICULTY_TIMINGS };
    for (const row of data?.settings ?? []) {
      if (row.key === "max_heartbeat_cap_seconds" && row.value?.value) {
        cap = Number(row.value.value);
      }
      if (row.key === "inactivity_timeout_seconds" && row.value?.value) {
        timeout = Number(row.value.value);
      }
      if (row.key === "difficulty_timings" && row.value?.value) {
        timings = {
          ...DEFAULT_DIFFICULTY_TIMINGS,
          ...(row.value.value as Partial<DifficultyTimingsMap>),
        };
      }
    }
    return { cap, timeout, timings };
  }, [data?.settings]);

  const [maxCapOverride, setMaxCapOverride] = useState<number | null>(null);
  const [inactivityOverride, setInactivityOverride] = useState<number | null>(null);
  const [timingsOverride, setTimingsOverride] = useState<DifficultyTimingsMap | null>(null);
  const maxCap = maxCapOverride ?? serverDefaults.cap;
  const inactivityTimeout = inactivityOverride ?? serverDefaults.timeout;
  const difficultyTimings = timingsOverride ?? serverDefaults.timings;

  const setMaxCap = (val: number) => setMaxCapOverride(val);
  const setInactivityTimeout = (val: number) => setInactivityOverride(val);
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      await updateSettings.mutateAsync({
        maxHeartbeatCapSeconds: Number(maxCap),
        inactivityTimeoutSeconds: Number(inactivityTimeout),
        difficultyTimings,
      });
      setMessage({ type: "success", text: "Platform settings saved and audited." });
    } catch (err) {
      setMessage({
        type: "destructive",
        text: err instanceof Error ? err.message : "Failed to update settings.",
      });
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
          Configuration
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
          Platform Settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Configure time-tracking caps and inspect core accountability policies.
        </p>
      </div>

      {/* Immutable Policy Summary */}
      <Card className="border-primary/20 bg-accent/35">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Non-Negotiable Mastery Policy
            </CardTitle>
            <Badge variant="default">
              <Lock className="h-3 w-3" /> Enforced Server-Side
            </Badge>
          </div>
          <CardDescription>
            Core academic integrity rules are enforced in Firestore security rules and server
            endpoints.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2.5 sm:grid-cols-3 text-xs">
          <div className="rounded-xl border border-border/80 bg-card p-3">
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              90% Latest Gate
            </p>
            <p className="mt-1 text-muted-foreground">
              Qualification depends strictly on the latest completed attempt.
            </p>
          </div>
          <div className="rounded-xl border border-border/80 bg-card p-3">
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Zero Key Exposure
            </p>
            <p className="mt-1 text-muted-foreground">
              Answer keys &amp; private notes are never sent to student clients.
            </p>
          </div>
          <div className="rounded-xl border border-border/80 bg-card p-3">
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Permanent Unlocks
            </p>
            <p className="mt-1 text-muted-foreground">
              Once unlocked, topics remain permanently accessible.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Activity &amp; Time Tracking</CardTitle>
          <CardDescription>Server-enforced delta limits prevent idle time inflation.</CardDescription>
        </CardHeader>
        <CardContent>
          {isError && (
            <Alert variant="destructive" className="mb-4">
              {error instanceof Error ? error.message : "Failed to load platform settings."}
            </Alert>
          )}
          {message && (
            <Alert variant={message.type} className="mb-4">
              {message.text}
            </Alert>
          )}
          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-36 rounded-lg" />
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="maxCap">Max Heartbeat Delta Cap (seconds)</Label>
                <Input
                  id="maxCap"
                  type="number"
                  min={15}
                  max={120}
                  value={maxCap}
                  onChange={(e) => setMaxCap(Number(e.target.value))}
                />
                <p className="text-xs text-muted-foreground">
                  Valid range: 15–120 seconds per heartbeat tick.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="inactivity">Client Inactivity Cutoff (seconds)</Label>
                <Input
                  id="inactivity"
                  type="number"
                  min={30}
                  max={300}
                  value={inactivityTimeout}
                  onChange={(e) => setInactivityTimeout(Number(e.target.value))}
                />
                <p className="text-xs text-muted-foreground">
                  Pauses active study timers when no user input occurs within 30–300 seconds.
                </p>
              </div>

              <div className="space-y-2.5 border-t border-border pt-4">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-primary" />
                  <Label className="text-sm font-semibold">
                    Difficulty-Based Question Timing (seconds)
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Default allocated time per question by difficulty. Changes apply only to future
                  assessment attempts and never alter active or historical attempts.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {DIFFICULTY_LEVELS.map((diffKey) => (
                    <div key={diffKey} className="space-y-1">
                      <Label htmlFor={`diff-time-${diffKey}`} className="text-xs">
                        {DIFFICULTY_LABELS[diffKey]} (default {DEFAULT_DIFFICULTY_TIMINGS[diffKey]}s)
                      </Label>
                      <Input
                        id={`diff-time-${diffKey}`}
                        type="number"
                        min={5}
                        max={3600}
                        value={difficultyTimings[diffKey]}
                        onChange={(e) =>
                          setTimingsOverride({
                            ...difficultyTimings,
                            [diffKey]: Number(e.target.value),
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>

              <Button type="submit" disabled={updateSettings.isPending}>
                {updateSettings.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {updateSettings.isPending ? "Saving..." : "Save Settings"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
