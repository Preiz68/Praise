"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Swords,
  Save,
  Loader2,
  ShieldAlert,
  Award,
  Layers,
  Ban,
  RotateCcw,
  CheckCircle2,
  Flag,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  AcademicLevelTier,
  AchievementDefinition,
  ArenaPlatformConfig,
} from "@/types/arena";

interface AdminConfigPayload {
  arenaConfig: ArenaPlatformConfig;
  academicLevels: AcademicLevelTier[];
  achievements: AchievementDefinition[];
}

interface AdminBattlesPayload {
  battles: {
    battleId: string;
    mode: string;
    status: string;
    subjectTitle: string;
    topicTitle: string;
    questionCount: number;
    durationSeconds: number;
    participantNames: string[];
    suspiciousFlag: string | null;
    ratingsRevertedAt: string | null;
    createdAt: string;
  }[];
  reports: {
    id: string;
    battleId: string;
    reporterId: string;
    category: string;
    reason: string;
    status: string;
    createdAt: string;
    resolutionNote: string | null;
  }[];
}

function errMsg(e: unknown) {
  return e instanceof ApiClientError || e instanceof Error ? e.message : "Operation failed.";
}

export default function AdminArenaPage() {
  const qc = useQueryClient();
  const [notice, setNotice] = useState<{ kind: "success" | "destructive"; text: string } | null>(
    null
  );

  const configQuery = useQuery({
    queryKey: ["admin", "arena", "config"],
    queryFn: () => apiFetch<AdminConfigPayload>("/api/admin/arena/config"),
  });

  const battlesQuery = useQuery({
    queryKey: ["admin", "arena", "battles"],
    queryFn: () => apiFetch<AdminBattlesPayload>("/api/admin/arena/battles"),
  });

  const [draftConfig, setDraftConfig] = useState<ArenaPlatformConfig | null>(null);
  const [draftQCountsStr, setDraftQCountsStr] = useState<string | null>(null);
  const [draftDurationsStr, setDraftDurationsStr] = useState<string | null>(null);
  const [draftLevels, setDraftLevels] = useState<AcademicLevelTier[] | null>(null);
  const [draftAchievements, setDraftAchievements] = useState<AchievementDefinition[] | null>(null);

  const effectiveConfig = draftConfig ?? configQuery.data?.arenaConfig ?? null;
  const effectiveLevels = draftLevels ?? configQuery.data?.academicLevels ?? [];
  const effectiveAchievements = draftAchievements ?? configQuery.data?.achievements ?? [];

  const qCountsStr =
    draftQCountsStr ??
    (effectiveConfig ? effectiveConfig.allowedQuestionCounts.join(", ") : "5, 10, 15");
  const durationsStr =
    draftDurationsStr ??
    (effectiveConfig
      ? effectiveConfig.allowedDurationsSeconds.map((s) => Math.round(s / 60)).join(", ")
      : "2, 5, 10");

  const updateConfigField = <K extends keyof ArenaPlatformConfig>(
    key: K,
    val: ArenaPlatformConfig[K]
  ) => {
    if (!effectiveConfig) return;
    setDraftConfig({ ...effectiveConfig, [key]: val });
  };

  const saveConfigMutation = useMutation({
    mutationFn: (payload: Partial<AdminConfigPayload>) =>
      apiFetch("/api/admin/arena/config", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setNotice({ kind: "success", text: "Arena settings saved and logged to admin audit trail." });
      setDraftConfig(null);
      setDraftQCountsStr(null);
      setDraftDurationsStr(null);
      setDraftLevels(null);
      setDraftAchievements(null);
      void qc.invalidateQueries({ queryKey: ["admin", "arena", "config"] });
    },
    onError: (e) => setNotice({ kind: "destructive", text: errMsg(e) }),
  });

  const handleSaveBattleRules = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveConfig) return;
    const parsedCounts = qCountsStr
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 30);
    const parsedDurations = durationsStr
      .split(",")
      .map((s) => Number(s.trim()) * 60)
      .filter((n) => Number.isInteger(n) && n >= 60 && n <= 1800);

    if (parsedCounts.length === 0 || parsedDurations.length === 0) {
      setNotice({
        kind: "destructive",
        text: "Provide at least one valid question count and duration (in minutes).",
      });
      return;
    }

    const defaultQ = parsedCounts.includes(effectiveConfig.defaultQuestionCount)
      ? effectiveConfig.defaultQuestionCount
      : parsedCounts[0]!;
    const defaultDur = parsedDurations.includes(effectiveConfig.defaultDurationSeconds)
      ? effectiveConfig.defaultDurationSeconds
      : parsedDurations[0]!;

    saveConfigMutation.mutate({
      arenaConfig: {
        ...effectiveConfig,
        allowedQuestionCounts: parsedCounts,
        defaultQuestionCount: defaultQ,
        allowedDurationsSeconds: parsedDurations,
        defaultDurationSeconds: defaultDur,
      },
    });
  };

  // Moderation state
  const [modTarget, setModTarget] = useState<{
    battleId: string;
    action: "cancel" | "void_and_revert_ratings" | "resolve_reports";
  } | null>(null);
  const [modReason, setModReason] = useState("");

  const moderateMutation = useMutation({
    mutationFn: () => {
      if (!modTarget) throw new Error("No battle selected");
      return apiFetch(`/api/admin/arena/battles/${modTarget.battleId}/moderate`, {
        method: "POST",
        body: JSON.stringify({
          action: modTarget.action,
          reason: modReason,
        }),
      });
    },
    onSuccess: () => {
      setNotice({
        kind: "success",
        text: "Moderation action completed and recorded in the immutable admin audit log.",
      });
      setModTarget(null);
      setModReason("");
      void qc.invalidateQueries({ queryKey: ["admin", "arena", "battles"] });
    },
    onError: (e) => setNotice({ kind: "destructive", text: errMsg(e) }),
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
          Competitive Academic Arena
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-foreground">
          Arena Control &amp; Moderation
        </h1>
        <p className="text-sm text-muted-foreground">
          Configure battle formats, multi-participant limits, Elo calibration, Academic Status
          tiers, achievements, and audit-backed match moderation.
        </p>
      </div>

      {notice && <Alert variant={notice.kind}>{notice.text}</Alert>}

      <Tabs defaultValue="rules">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="rules">
            <Swords className="mr-1.5 h-3.5 w-3.5" /> Battle &amp; Rating Rules
          </TabsTrigger>
          <TabsTrigger value="status">
            <Layers className="mr-1.5 h-3.5 w-3.5" /> Academic Status Tiers
          </TabsTrigger>
          <TabsTrigger value="achievements">
            <Award className="mr-1.5 h-3.5 w-3.5" /> Achievements
          </TabsTrigger>
          <TabsTrigger value="moderation">
            <ShieldAlert className="mr-1.5 h-3.5 w-3.5" /> Battles &amp; Reports
            {(battlesQuery.data?.reports.filter((r) => r.status === "open").length ?? 0) > 0 && (
              <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">
                {battlesQuery.data!.reports.filter((r) => r.status === "open").length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* RULES TAB */}
        <TabsContent value="rules">
          {configQuery.isLoading || !effectiveConfig ? (
            <Card>
              <CardContent className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading Arena configuration...
              </CardContent>
            </Card>
          ) : (
            <form onSubmit={handleSaveBattleRules} className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Availability &amp; Access Switches</CardTitle>
                  <CardDescription>
                    Control live matchmaking, open lobbies, invitation rules, and answer locking.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                  {(
                    [
                      {
                        key: "battlesEnabled",
                        title: "Enable Academic Battles",
                        desc: "Master switch for challenge creation, joining, and matchmaking.",
                      },
                      {
                        key: "matchmakingEnabled",
                        title: "Open Matchmaking Queue",
                        desc: "Allow students to auto-pair across mutually unlocked topics.",
                      },
                      {
                        key: "openLobbiesEnabled",
                        title: "Open Multi-Player Lobbies",
                        desc: "Allow hosts to list open rooms joinable by eligible peers.",
                      },
                      {
                        key: "inviteOnly",
                        title: "Invitation-Only Mode",
                        desc: "Restrict battles strictly to direct student invitations.",
                      },
                      {
                        key: "allowAnswerModification",
                        title: "Allow Answer Modification",
                        desc: "Default OFF (answers lock immediately upon submission).",
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-4 rounded-xl border border-border p-3.5"
                    >
                      <div>
                        <p className="text-sm font-semibold text-foreground">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.desc}</p>
                      </div>
                      <Switch
                        checked={effectiveConfig[item.key]}
                        onCheckedChange={(checked) => updateConfigField(item.key, checked)}
                      />
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Format, Participants &amp; Elo Parameters</CardTitle>
                  <CardDescription>
                    Supports 2-player duels up to N-player multi-competitor battles.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Max Participants per Battle (2–16)</Label>
                    <Input
                      type="number"
                      min={2}
                      max={16}
                      value={effectiveConfig.maxParticipantsLimit}
                      onChange={(e) =>
                        updateConfigField("maxParticipantsLimit", Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Allowed Question Counts (comma-separated)</Label>
                    <Input
                      value={qCountsStr}
                      onChange={(e) => setDraftQCountsStr(e.target.value)}
                      placeholder="5, 10, 15"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Default Question Count</Label>
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      value={effectiveConfig.defaultQuestionCount}
                      onChange={(e) =>
                        updateConfigField("defaultQuestionCount", Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Allowed Durations in Minutes (comma-separated)</Label>
                    <Input
                      value={durationsStr}
                      onChange={(e) => setDraftDurationsStr(e.target.value)}
                      placeholder="2, 5, 10"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Default Duration (seconds)</Label>
                    <Input
                      type="number"
                      min={60}
                      max={1800}
                      value={effectiveConfig.defaultDurationSeconds}
                      onChange={(e) =>
                        updateConfigField("defaultDurationSeconds", Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Question Difficulty Filter</Label>
                    <select
                      className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                      value={effectiveConfig.difficultyFilter}
                      onChange={(e) =>
                        updateConfigField(
                          "difficultyFilter",
                          e.target.value as ArenaPlatformConfig["difficultyFilter"]
                        )
                      }
                    >
                      <option value="all">All difficulties</option>
                      <option value="easy">Easy only</option>
                      <option value="medium">Medium only</option>
                      <option value="hard">Hard only</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Initial Elo Rating</Label>
                    <Input
                      type="number"
                      min={800}
                      max={2000}
                      value={effectiveConfig.initialRating}
                      onChange={(e) => updateConfigField("initialRating", Number(e.target.value))}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Provisional Battles Count</Label>
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      value={effectiveConfig.provisionalBattlesCount}
                      onChange={(e) =>
                        updateConfigField("provisionalBattlesCount", Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Max Rated Rematches / 24h (Anti-Boost)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={effectiveConfig.maxRatedRematchesPer24h}
                      onChange={(e) =>
                        updateConfigField("maxRatedRematchesPer24h", Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Provisional K-Factor</Label>
                    <Input
                      type="number"
                      min={8}
                      max={80}
                      value={effectiveConfig.kFactorProvisional}
                      onChange={(e) =>
                        updateConfigField("kFactorProvisional", Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Standard K-Factor</Label>
                    <Input
                      type="number"
                      min={8}
                      max={64}
                      value={effectiveConfig.kFactorStandard}
                      onChange={(e) => updateConfigField("kFactorStandard", Number(e.target.value))}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Veteran K-Factor (1800+ &amp; 30+ battles)</Label>
                    <Input
                      type="number"
                      min={4}
                      max={48}
                      value={effectiveConfig.kFactorVeteran}
                      onChange={(e) => updateConfigField("kFactorVeteran", Number(e.target.value))}
                    />
                  </div>
                </CardContent>
              </Card>

              <Button type="submit" disabled={saveConfigMutation.isPending}>
                {saveConfigMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Battle &amp; Rating Rules
              </Button>
            </form>
          )}
        </TabsContent>

        {/* ACADEMIC STATUS TIERS TAB */}
        <TabsContent value="status">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Academic Status Progression Tiers</CardTitle>
              <CardDescription>
                Thresholds count permanent distinct topics mastered (90% threshold). Retakes never
                inflate counts.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {effectiveLevels.map((tier, idx) => (
                  <div
                    key={tier.level}
                    className="grid grid-cols-[56px_1fr_110px] items-center gap-2.5 rounded-xl border border-border p-3"
                  >
                    <Badge variant="secondary" className="justify-center">
                      Lv.{idx + 1}
                    </Badge>
                    <Input
                      value={tier.title}
                      onChange={(e) => {
                        const next = effectiveLevels.map((t, i) =>
                          i === idx ? { ...t, title: e.target.value } : t
                        );
                        setDraftLevels(next);
                      }}
                    />
                    <Input
                      type="number"
                      min={0}
                      disabled={idx === 0}
                      value={tier.minTopicsMastered}
                      onChange={(e) => {
                        const next = effectiveLevels.map((t, i) =>
                          i === idx ? { ...t, minTopicsMastered: Number(e.target.value) } : t
                        );
                        setDraftLevels(next);
                      }}
                    />
                  </div>
                ))}
              </div>
              <Button
                disabled={saveConfigMutation.isPending}
                onClick={() => saveConfigMutation.mutate({ academicLevels: effectiveLevels })}
              >
                {saveConfigMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Academic Status Tiers
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ACHIEVEMENTS TAB */}
        <TabsContent value="achievements">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Achievement &amp; Badge Definitions</CardTitle>
              <CardDescription>
                Toggle active milestones and tune server-verified qualification thresholds.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                {effectiveAchievements.map((ach, idx) => (
                  <div
                    key={ach.code}
                    className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">{ach.title}</span>
                        <Badge variant="outline" className="uppercase text-[10px]">
                          {ach.tier}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px]">
                          {ach.category.replace("_", " ")}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{ach.description}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-24">
                        <Label className="text-[11px]">Threshold</Label>
                        <Input
                          type="number"
                          min={0}
                          value={ach.thresholdValue}
                          onChange={(e) => {
                            const next = effectiveAchievements.map((a, i) =>
                              i === idx ? { ...a, thresholdValue: Number(e.target.value) } : a
                            );
                            setDraftAchievements(next);
                          }}
                        />
                      </div>
                      <div className="pt-4">
                        <Switch
                          checked={ach.isActive}
                          onCheckedChange={(checked) => {
                            const next = effectiveAchievements.map((a, i) =>
                              i === idx ? { ...a, isActive: checked } : a
                            );
                            setDraftAchievements(next);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <Button
                disabled={saveConfigMutation.isPending}
                onClick={() => saveConfigMutation.mutate({ achievements: effectiveAchievements })}
              >
                {saveConfigMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Achievement Definitions
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* MODERATION TAB */}
        <TabsContent value="moderation" className="space-y-6">
          {modTarget && (
            <Card className="border-amber-300 bg-amber-50/70">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  Confirm Moderation Action ({modTarget.action.replace(/_/g, " ")})
                </CardTitle>
                <CardDescription>
                  Battle {modTarget.battleId} — Original battle history is preserved with an
                  immutable admin audit entry.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  value={modReason}
                  onChange={(e) => setModReason(e.target.value)}
                  placeholder="Enter mandatory audit reason (min 5 characters)..."
                />
                <div className="flex gap-2">
                  <Button
                    disabled={moderateMutation.isPending || modReason.trim().length < 5}
                    onClick={() => moderateMutation.mutate()}
                  >
                    {moderateMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    Execute &amp; Log Audit
                  </Button>
                  <Button variant="ghost" onClick={() => setModTarget(null)}>
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Flag className="h-4 w-4 text-primary" /> Player Dispute Reports
              </CardTitle>
              <CardDescription>Reports submitted by battle participants</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(battlesQuery.data?.reports ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No player reports filed.</p>
              ) : (
                battlesQuery.data!.reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="flex flex-col gap-3 rounded-xl border border-border p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={rep.status === "open" ? "warning" : "success"}>
                          {rep.status}
                        </Badge>
                        <span className="text-xs font-semibold uppercase text-muted-foreground">
                          {rep.category.replace(/_/g, " ")}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Battle: {rep.battleId}
                        </span>
                      </div>
                      <p className="text-sm text-foreground">{rep.reason}</p>
                      {rep.resolutionNote && (
                        <p className="text-xs text-emerald-700">
                          Resolution: {rep.resolutionNote}
                        </p>
                      )}
                    </div>
                    {rep.status === "open" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setModTarget({ battleId: rep.battleId, action: "resolve_reports" });
                          setModReason("");
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                      </Button>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Battles &amp; Suspicious Flags</CardTitle>
              <CardDescription>
                Cancel compromised live matches or void &amp; revert ratings on completed battles.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {battlesQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading battles...</p>
              ) : (battlesQuery.data?.battles ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No battles recorded yet.</p>
              ) : (
                battlesQuery.data!.battles.map((b) => (
                  <div
                    key={b.battleId}
                    className="flex flex-col gap-3 rounded-xl border border-border p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {b.subjectTitle} · {b.topicTitle}
                        </span>
                        <Badge variant="secondary">{b.status}</Badge>
                        {b.suspiciousFlag && (
                          <Badge variant="warning">Flag: {b.suspiciousFlag}</Badge>
                        )}
                        {b.ratingsRevertedAt && (
                          <Badge variant="outline">Ratings Reverted</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {b.participantNames.join(" vs ")} · {b.questionCount}Q ·{" "}
                        {Math.round(b.durationSeconds / 60)}m ·{" "}
                        {b.createdAt ? new Date(b.createdAt).toLocaleString() : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(b.status === "pending_invite" ||
                        b.status === "lobby" ||
                        b.status === "countdown" ||
                        b.status === "active") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setModTarget({ battleId: b.battleId, action: "cancel" });
                            setModReason("");
                          }}
                        >
                          <Ban className="h-3.5 w-3.5" /> Cancel Match
                        </Button>
                      )}
                      {b.status === "completed" && !b.ratingsRevertedAt && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setModTarget({
                              battleId: b.battleId,
                              action: "void_and_revert_ratings",
                            });
                            setModReason("");
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Void &amp; Revert Ratings
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
