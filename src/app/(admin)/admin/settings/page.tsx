"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Save, Loader2, ShieldCheck, Lock, CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import {
  DEFAULT_DIFFICULTY_TIMINGS,
  DIFFICULTY_LABELS,
  DIFFICULTY_LEVELS,
  type DifficultyTimingsMap,
} from "@/lib/timing/difficulty";
import {
  ASSESSMENT_SECURITY_DOC_ID,
  DEFAULT_ASSESSMENT_SECURITY_CONFIG,
  normalizeAssessmentSecurityConfig,
  type AssessmentSecurityConfig,
} from "@/modules/assessment-security/types";
import { apiFetch } from "@/lib/http/client";
import {
  useAdminSettingsQuery,
  useUpdateAdminSettingsMutation,
} from "@/hooks/queries/usePlatformQueries";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RankingConfigCard } from "@/components/admin/RankingConfigCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

export default function AdminSettingsPage() {
  const { data, isLoading, isError, error } = useAdminSettingsQuery();
  const updateSettings = useUpdateAdminSettingsMutation();

  const serverDefaults = useMemo(() => {
    let cap = 45;
    let timeout = 60;
    let timings: DifficultyTimingsMap = { ...DEFAULT_DIFFICULTY_TIMINGS };
    let security: AssessmentSecurityConfig = { ...DEFAULT_ASSESSMENT_SECURITY_CONFIG };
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
      if (row.key === ASSESSMENT_SECURITY_DOC_ID && row.value?.value) {
        security = normalizeAssessmentSecurityConfig(
          row.value.value as unknown as Record<string, unknown>
        );
      }
    }
    return { cap, timeout, timings, security };
  }, [data?.settings]);

  const [maxCapOverride, setMaxCapOverride] = useState<number | null>(null);
  const [inactivityOverride, setInactivityOverride] = useState<number | null>(null);
  const [timingsOverride, setTimingsOverride] = useState<DifficultyTimingsMap | null>(null);
  const [securityOverride, setSecurityOverride] = useState<AssessmentSecurityConfig | null>(null);
  const maxCap = maxCapOverride ?? serverDefaults.cap;
  const inactivityTimeout = inactivityOverride ?? serverDefaults.timeout;
  const difficultyTimings = timingsOverride ?? serverDefaults.timings;
  const assessmentSecurity = securityOverride ?? serverDefaults.security;

  const integrityQuery = useQuery({
    queryKey: ["admin", "integrity-events"],
    queryFn: () =>
      apiFetch<{
        events: {
          id: string;
          studentName: string;
          topicTitle: string;
          event_type: string;
          timestamp: string;
          metadata: Record<string, unknown>;
        }[];
      }>("/api/admin/integrity-events"),
  });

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
        assessmentSecurity,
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

              <div className="space-y-3 border-t border-border pt-4">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-primary" />
                  <Label className="text-sm font-semibold">
                    Assessment Security &amp; Anti-Cheating Controls
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Applies to formal topic assessments. Practice sessions stay isolated unless
                  explicitly enabled below.
                </p>

                <div className="space-y-2.5">
                  {(
                    [
                      {
                        key: "strictExitTermination",
                        label: "Strict application/tab exit termination",
                        desc: "Automatically terminates the attempt when the assessment page becomes hidden.",
                      },
                      {
                        key: "requireFullscreen",
                        label: "Require fullscreen before starting",
                        desc: "Prompts supported browsers to enter fullscreen before starting.",
                      },
                      {
                        key: "terminateOnFullscreenExit",
                        label: "Terminate on fullscreen exit",
                        desc: "Ends the attempt if the student exits fullscreen during the assessment.",
                      },
                      {
                        key: "enforceSingleSessionLock",
                        label: "Single active assessment session lock",
                        desc: "Prevents concurrent attempts across topics or duplicate logins.",
                      },
                      {
                        key: "shuffleQuestionsOnAllAttempts",
                        label: "Shuffle question order on every attempt",
                        desc: "Randomizes question order per attempt.",
                      },
                      {
                        key: "shuffleOptionsOnAllAttempts",
                        label: "Shuffle MCQ options on every attempt",
                        desc: "Randomizes option order while keeping grading keys synced.",
                      },
                      {
                        key: "showWatermark",
                        label: "Personalized question watermark",
                        desc: "Displays a subtle student, assessment, and session watermark.",
                      },
                      {
                        key: "allowRetakeAfterTermination",
                        label: "Allow retakes after termination",
                        desc: "When disabled, terminated attempts require administrator intervention.",
                      },
                      {
                        key: "applyToPracticeMode",
                        label: "Apply strict security to Practice Mode",
                        desc: "Off by default so Practice Mode remains low-stakes.",
                      },
                      {
                        key: "cameraMonitoringEnabled",
                        label: "Camera pattern monitoring (MediaPipe)",
                        desc: "Locally detects face absence, multiple faces, and sustained head/gaze deviations.",
                      },
                      {
                        key: "audioMonitoringEnabled",
                        label: "Audio activity monitoring (Web Audio API)",
                        desc: "Locally detects sustained speech activity without storing raw audio.",
                      },
                      {
                        key: "requireCameraPermission",
                        label: "Require camera permission before starting",
                        desc: "Blocks assessment start unless camera access is granted.",
                      },
                      {
                        key: "requireMicrophonePermission",
                        label: "Require microphone permission before starting",
                        desc: "Blocks assessment start unless microphone access is granted.",
                      },
                      {
                        key: "holdProgressionPendingReview",
                        label: "Hold topic progression pending integrity review",
                        desc: "Prevents flagged attempts near 90% mastery from unlocking the next topic until reviewed.",
                      },
                      {
                        key: "highConcernAlwaysReview",
                        label: "Flag all HIGH/VERY HIGH concern attempts regardless of score",
                        desc: "When off, only attempts near the 90% mastery band or severe policy events trigger review.",
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/50 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground">{item.label}</p>
                        <p className="text-[11px] text-muted-foreground">{item.desc}</p>
                      </div>
                      <Switch
                        checked={assessmentSecurity[item.key]}
                        onCheckedChange={(checked) =>
                          setSecurityOverride({
                            ...assessmentSecurity,
                            [item.key]: checked,
                          })
                        }
                      />
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 pt-1">
                  <div className="space-y-1">
                    <Label htmlFor="sec-hb-timeout" className="text-xs">
                      Session Heartbeat Lease Timeout (seconds)
                    </Label>
                    <Input
                      id="sec-hb-timeout"
                      type="number"
                      min={30}
                      max={600}
                      value={assessmentSecurity.heartbeatTimeoutSeconds}
                      onChange={(e) =>
                        setSecurityOverride({
                          ...assessmentSecurity,
                          heartbeatTimeoutSeconds: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sec-review-margin" className="text-xs">
                      Mastery Review Margin (±% around 90%)
                    </Label>
                    <Input
                      id="sec-review-margin"
                      type="number"
                      min={0}
                      max={25}
                      value={assessmentSecurity.masteryReviewMarginPercent}
                      onChange={(e) =>
                        setSecurityOverride({
                          ...assessmentSecurity,
                          masteryReviewMarginPercent: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sec-head-dur" className="text-xs">
                      Head Deviation Threshold (ms)
                    </Label>
                    <Input
                      id="sec-head-dur"
                      type="number"
                      min={1500}
                      max={30000}
                      step={500}
                      value={assessmentSecurity.headDeviationDurationMs}
                      onChange={(e) =>
                        setSecurityOverride({
                          ...assessmentSecurity,
                          headDeviationDurationMs: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sec-retention" className="text-xs">
                      Evidence Retention (days)
                    </Label>
                    <Input
                      id="sec-retention"
                      type="number"
                      min={7}
                      max={365}
                      value={assessmentSecurity.evidenceRetentionDays}
                      onChange={(e) =>
                        setSecurityOverride({
                          ...assessmentSecurity,
                          evidenceRetentionDays: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sec-grace" className="text-xs">
                      Exit Grace Period (0 = immediate)
                    </Label>
                    <Input
                      id="sec-grace"
                      type="number"
                      min={0}
                      max={30}
                      value={assessmentSecurity.exitGracePeriodSeconds}
                      onChange={(e) =>
                        setSecurityOverride({
                          ...assessmentSecurity,
                          exitGracePeriodSeconds: Number(e.target.value),
                        })
                      }
                    />
                  </div>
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

      {/* Integrity Event Log Viewer */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Assessment Integrity Events</CardTitle>
          <CardDescription>
            Audit log of lifecycle transitions, exit signals, and session conflicts. Events record
            observed signals, not automatic accusations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {integrityQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          ) : (integrityQuery.data?.events ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">No integrity events logged yet.</p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {(integrityQuery.data?.events ?? []).slice(0, 25).map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-background/50 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">
                      {ev.studentName} · {ev.topicTitle}
                    </p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {new Date(ev.timestamp).toLocaleString()}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {ev.event_type}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <RankingConfigCard />
    </div>
  );
}
