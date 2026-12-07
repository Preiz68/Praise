"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Swords,
  Zap,
  Users,
  Inbox,
  Radio,
  History as HistoryIcon,
  Trophy,
  Loader2,
  Search,
  Check,
  X,
  Play,
  Flag,
  Crown,
  Lock,
  Timer,
  Hash,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AcademicStatusCard } from "@/components/arena/AcademicStatusCard";
import { LeaderboardsPanel } from "@/components/arena/LeaderboardsPanel";
import { cn } from "@/lib/utils/cn";
import type {
  ArenaPlatformConfig,
  BattleLiveStateDoc,
  BattleResultSummary,
  CompetitiveProfileDTO,
} from "@/types/arena";

interface EligibleTopic {
  id: string;
  subjectId: string;
  subjectTitle: string;
  title: string;
  displayOrder: number;
  availableQuestionsCount: number;
}

interface ArenaOverview {
  profile: CompetitiveProfileDTO;
  arenaConfig: ArenaPlatformConfig;
  eligibleTopics: EligibleTopic[];
  incomingChallenges: BattleLiveStateDoc[];
  outgoingChallenges: BattleLiveStateDoc[];
  openLobbies: BattleLiveStateDoc[];
  activeBattles: BattleLiveStateDoc[];
  matchmaking: { status: "idle" | "searching" | "matched"; battleId: string | null; queuedAt: string | null };
}

interface OpponentRow {
  studentId: string;
  displayName: string;
  avatarUrl: string | null;
  academicLevel: number;
  academicTitle: string;
  globalRating: number;
  provisional: boolean;
  totalBattles: number;
  mutualTopicsCount: number;
  mutualTopicIds: string[];
}

interface SubjectOption {
  id: string;
  title: string;
  topics: { id: string; title: string }[];
}

function errMsg(e: unknown) {
  return e instanceof ApiClientError || e instanceof Error ? e.message : "Something went wrong.";
}

function initialsOf(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "S"
  );
}

export function PlayerAvatar({
  name,
  size = "md",
  highlight = false,
}: {
  name: string;
  size?: "sm" | "md" | "lg";
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl font-bold text-white",
        highlight ? "bg-primary ring-2 ring-primary/35" : "bg-[#22352f]",
        size === "sm" && "h-8 w-8 text-[11px]",
        size === "md" && "h-10 w-10 text-xs",
        size === "lg" && "h-16 w-16 text-lg"
      )}
    >
      {initialsOf(name)}
    </div>
  );
}

function BattleRow({
  live,
  currentUserId,
  actions,
}: {
  live: BattleLiveStateDoc;
  currentUserId: string;
  actions: React.ReactNode;
}) {
  const names = live.participant_ids.map(
    (uid) => (uid === currentUserId ? "You" : live.participants[uid]?.displayName) ?? "Student"
  );
  const host = live.participants[live.host_id]?.displayName ?? "Host";
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-foreground">{live.topic_title}</p>
          <Badge variant="outline">{live.subject_title}</Badge>
          <Badge variant="secondary" className="capitalize">
            {live.mode.replace("_", " ")}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          Host: {live.host_id === currentUserId ? "You" : host} · {live.participant_ids.length}/
          {live.max_participants} players · {live.question_count} questions ·{" "}
          {Math.round(live.duration_seconds / 60)} min
        </p>
        <p className="truncate text-xs text-muted-foreground">{names.join(" · ")}</p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function ArenaHub({
  currentUserId,
  subjects,
  initialTab = "overview",
  initialOpponentId = null,
}: {
  currentUserId: string;
  subjects: SubjectOption[];
  initialTab?: string;
  initialOpponentId?: string | null;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState(initialTab);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["arena", "overview"],
    queryFn: () => apiFetch<ArenaOverview>("/api/arena/overview"),
    refetchInterval: 6000,
  });

  const data = overviewQuery.data;
  const cfg = data?.arenaConfig;

  // ---------- Matchmaking ----------
  const [mmSubjectId, setMmSubjectId] = useState("");
  const [mmTopicId, setMmTopicId] = useState("");
  const [mmPlayers, setMmPlayers] = useState(2);
  const searching = data?.matchmaking.status === "searching";

  const mmEnter = useMutation({
    mutationFn: () =>
      apiFetch<{ status: "searching" | "matched"; battleId: string | null }>(
        "/api/arena/matchmaking",
        {
          method: "POST",
          body: JSON.stringify({
            subjectId: mmSubjectId || null,
            topicId: mmTopicId || null,
            desiredParticipants: mmPlayers,
          }),
        }
      ),
    onSuccess: (res) => {
      if (res.status === "matched" && res.battleId) {
        router.push(`/arena/battles/${res.battleId}`);
      } else {
        setNotice({ kind: "success", text: "You're in the queue. Searching for opponents..." });
        void qc.invalidateQueries({ queryKey: ["arena", "overview"] });
      }
    },
    onError: (e) => setNotice({ kind: "error", text: errMsg(e) }),
  });

  const mmLeave = useMutation({
    mutationFn: () => apiFetch("/api/arena/matchmaking", { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["arena", "overview"] }),
  });

  // While searching, re-attempt matching every 4s (server matches atomically)
  const mmEnterRef = useRef(mmEnter);
  useEffect(() => {
    mmEnterRef.current = mmEnter;
  });
  useEffect(() => {
    if (!searching) return;
    const id = window.setInterval(() => {
      if (!mmEnterRef.current.isPending) mmEnterRef.current.mutate();
    }, 4000);
    return () => window.clearInterval(id);
  }, [searching]);

  useEffect(() => {
    if (data?.matchmaking.status === "matched" && data.matchmaking.battleId) {
      const live = data.activeBattles.find((b) => b.battle_id === data.matchmaking.battleId);
      if (live) router.push(`/arena/battles/${live.battle_id}`);
    }
  }, [data, router]);

  // ---------- Direct / lobby challenge creator ----------
  const [search, setSearch] = useState("");
  const [selectedOpponents, setSelectedOpponents] = useState<string[]>(
    initialOpponentId ? [initialOpponentId] : []
  );
  const [challengeMode, setChallengeMode] = useState<"direct" | "open_lobby">("direct");
  const [lobbySize, setLobbySize] = useState(4);
  const [topicChoice, setTopicChoice] = useState("");
  const [qCountChoice, setQCountChoice] = useState<number | null>(null);
  const [durationChoice, setDurationChoice] = useState<number | null>(null);

  const opponentsQuery = useQuery({
    queryKey: ["arena", "opponents", search, selectedOpponents.join(",")],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set("q", search);
      if (selectedOpponents.length > 0) qs.set("opponentIds", selectedOpponents.join(","));
      return apiFetch<{ opponents: OpponentRow[]; mutualTopics: EligibleTopic[] | null }>(
        `/api/arena/opponents?${qs.toString()}`
      );
    },
    enabled: tab === "find",
  });

  const availableTopics: EligibleTopic[] = useMemo(() => {
    if (challengeMode === "direct") return opponentsQuery.data?.mutualTopics ?? [];
    return data?.eligibleTopics ?? [];
  }, [challengeMode, opponentsQuery.data, data]);

  const effectiveTopicId = availableTopics.some((t) => t.id === topicChoice)
    ? topicChoice
    : (availableTopics[0]?.id ?? "");
  const effectiveQCount = qCountChoice ?? cfg?.defaultQuestionCount ?? 10;
  const effectiveDuration = durationChoice ?? cfg?.defaultDurationSeconds ?? 300;
  const maxLimit = cfg?.maxParticipantsLimit ?? 8;

  const createChallenge = useMutation({
    mutationFn: () =>
      apiFetch<{ battleId: string }>("/api/arena/challenges", {
        method: "POST",
        body: JSON.stringify({
          mode: challengeMode,
          topicId: effectiveTopicId,
          invitedIds: challengeMode === "direct" ? selectedOpponents : [],
          maxParticipants:
            challengeMode === "direct" ? selectedOpponents.length + 1 : lobbySize,
          questionCount: effectiveQCount,
          durationSeconds: effectiveDuration,
        }),
      }),
    onSuccess: (res) => router.push(`/arena/battles/${res.battleId}`),
    onError: (e) => setNotice({ kind: "error", text: errMsg(e) }),
  });

  // ---------- Challenge actions ----------
  const joinBattle = useMutation({
    mutationFn: (battleId: string) =>
      apiFetch<{ battleId: string }>(`/api/arena/challenges/${battleId}/join`, { method: "POST" }),
    onSuccess: (res) => router.push(`/arena/battles/${res.battleId}`),
    onError: (e) => setNotice({ kind: "error", text: errMsg(e) }),
  });

  const cancelBattle = useMutation({
    mutationFn: (battleId: string) =>
      apiFetch(`/api/arena/challenges/${battleId}/cancel`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["arena", "overview"] }),
    onError: (e) => setNotice({ kind: "error", text: errMsg(e) }),
  });

  // ---------- Report dialog state ----------
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [reportCategory, setReportCategory] = useState("question_issue");
  const [reportReason, setReportReason] = useState("");
  const sendReport = useMutation({
    mutationFn: () =>
      apiFetch(`/api/arena/battles/${reportFor}/report`, {
        method: "POST",
        body: JSON.stringify({ category: reportCategory, reason: reportReason }),
      }),
    onSuccess: () => {
      setReportFor(null);
      setReportReason("");
      setNotice({ kind: "success", text: "Report submitted. An administrator will review it." });
    },
    onError: (e) => setNotice({ kind: "error", text: errMsg(e) }),
  });

  if (overviewQuery.isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading Academic Arena...
      </div>
    );
  }

  if (overviewQuery.isError || !data) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          {errMsg(overviewQuery.error)}
          <div className="mt-4">
            <Button onClick={() => overviewQuery.refetch()}>Retry</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const profile = data.profile;
  const pendingCount = data.incomingChallenges.length;
  const battlesDisabled = !data.arenaConfig.battlesEnabled;

  const subjectsFromEligible = Array.from(
    new Map(data.eligibleTopics.map((t) => [t.subjectId, t.subjectTitle])).entries()
  );

  const toggleOpponent = (uid: string) => {
    setSelectedOpponents((prev) =>
      prev.includes(uid)
        ? prev.filter((x) => x !== uid)
        : prev.length + 1 >= maxLimit
          ? prev
          : [...prev, uid]
    );
  };

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-2xl border border-[#1d3c34] bg-[#0c1d19] p-5 text-slate-50 sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-[#d95f2b]/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3.5 sm:gap-4">
            <img
              src="/images/pillar-arena.jpg"
              alt="Academic Arena emblem"
              className="h-14 w-14 shrink-0 rounded-2xl border border-emerald-400/25 object-cover shadow-md sm:h-16 sm:w-16"
            />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#f29e74]">
                Competitive Mastery
              </p>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Academic Arena</h1>
              <p className="text-xs text-emerald-100/75 sm:text-sm">
                Compete head-to-head or in multi-player lobbies. Accuracy wins.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 border-t border-white/10 pt-4 text-left md:border-t-0 md:pt-0 md:gap-5 md:text-right">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200/70 sm:text-[11px]">
                Rating
              </p>
              <p className="text-xl font-bold tabular-nums sm:text-2xl">
                {profile.globalRating}
                {profile.globalProvisional && (
                  <span className="ml-1 text-xs font-medium text-emerald-200/60">?</span>
                )}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200/70 sm:text-[11px]">
                Global Rank
              </p>
              <p className="text-xl font-bold tabular-nums text-[#f49d6e] sm:text-2xl">
                {profile.globalRank ? `#${profile.globalRank}` : "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200/70 sm:text-[11px]">
                W-L-D
              </p>
              <p className="text-xl font-bold tabular-nums sm:text-2xl">
                {profile.wins}-{profile.losses}-{profile.draws}
              </p>
            </div>
          </div>
        </div>
      </div>

      {battlesDisabled && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Academic Battles are currently paused by an administrator.
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={cn(
            "flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            notice.kind === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          )}
        >
          <span>{notice.text}</span>
          <button aria-label="Dismiss" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <div className="-mx-4 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0">
          <TabsList className="w-max">
            <TabsTrigger value="overview">
              <Trophy className="mr-1.5 h-3.5 w-3.5" /> Overview
            </TabsTrigger>
            <TabsTrigger value="find">
              <Users className="mr-1.5 h-3.5 w-3.5" /> Find Opponent
            </TabsTrigger>
            <TabsTrigger value="challenges">
              <Inbox className="mr-1.5 h-3.5 w-3.5" /> Challenges
              {pendingCount > 0 && (
                <span className="ml-1.5 rounded-full bg-spark px-1.5 text-[10px] font-bold text-spark-foreground">
                  {pendingCount}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="active">
              <Radio className="mr-1.5 h-3.5 w-3.5" /> Active Battles
              {data.activeBattles.length > 0 && (
                <span className="ml-1.5 h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
              )}
            </TabsTrigger>
            <TabsTrigger value="history">
              <HistoryIcon className="mr-1.5 h-3.5 w-3.5" /> Battle History
            </TabsTrigger>
            <TabsTrigger value="leaderboards">
              <Crown className="mr-1.5 h-3.5 w-3.5" /> Leaderboards
            </TabsTrigger>
          </TabsList>
        </div>

        {/* OVERVIEW */}
        <TabsContent value="overview" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <AcademicStatusCard status={profile.academicStatus} />
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Quick Match</CardTitle>
                <CardDescription>
                  Get paired automatically with a student who shares an unlocked topic.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {searching ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-accent px-4 py-3">
                    <span className="flex items-center gap-2 text-sm font-medium text-accent-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" /> Searching for opponents...
                    </span>
                    <Button size="sm" variant="outline" onClick={() => mmLeave.mutate()}>
                      Leave queue
                    </Button>
                  </div>
                ) : (
                  <Button
                    className="w-full"
                    disabled={
                      battlesDisabled ||
                      !data.arenaConfig.matchmakingEnabled ||
                      data.arenaConfig.inviteOnly ||
                      mmEnter.isPending
                    }
                    onClick={() => mmEnter.mutate()}
                  >
                    {mmEnter.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Zap className="h-4 w-4" />
                    )}
                    Find a Match
                  </Button>
                )}
                <div className="grid grid-cols-3 gap-3 text-center text-xs text-muted-foreground">
                  <div className="rounded-lg bg-secondary/60 p-2">
                    <p className="text-lg font-bold text-foreground tabular-nums">
                      {data.eligibleTopics.length}
                    </p>
                    Eligible topics
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-2">
                    <p className="text-lg font-bold text-foreground tabular-nums">{pendingCount}</p>
                    Invitations
                  </div>
                  <div className="rounded-lg bg-secondary/60 p-2">
                    <p className="text-lg font-bold text-foreground tabular-nums">
                      {data.activeBattles.length}
                    </p>
                    Live battles
                  </div>
                </div>
                <Button variant="ghost" size="sm" asChild className="w-full">
                  <Link href="/arena/profile/me">View my competitive profile</Link>
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">How winners are decided</CardTitle>
              <CardDescription>Transparent, accuracy-first scoring</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="grid gap-3 text-sm sm:grid-cols-4">
                {[
                  "Most correct answers",
                  "Higher accuracy %",
                  "Faster completion time (tie-break only)",
                  "Identical results → draw",
                ].map((s, i) => (
                  <li key={s} className="flex items-start gap-2 rounded-xl border border-border p-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
                      {i + 1}
                    </span>
                    <span className="text-foreground">{s}</span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </TabsContent>

        {/* FIND OPPONENT */}
        <TabsContent value="find" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Zap className="h-4 w-4 text-primary" /> Open Matchmaking
              </CardTitle>
              <CardDescription>
                Optionally narrow by subject or topic. Only your unlocked topics are used.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <select
                  className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                  value={mmSubjectId}
                  onChange={(e) => {
                    setMmSubjectId(e.target.value);
                    setMmTopicId("");
                  }}
                >
                  <option value="">Any subject</option>
                  {subjectsFromEligible.map(([id, title]) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Topic</Label>
                <select
                  className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                  value={mmTopicId}
                  onChange={(e) => setMmTopicId(e.target.value)}
                >
                  <option value="">Any unlocked topic</option>
                  {data.eligibleTopics
                    .filter((t) => !mmSubjectId || t.subjectId === mmSubjectId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Players</Label>
                <select
                  className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                  value={mmPlayers}
                  onChange={(e) => setMmPlayers(Number(e.target.value))}
                >
                  {Array.from({ length: maxLimit - 1 }, (_, i) => i + 2).map((n) => (
                    <option key={n} value={n}>
                      {n === 2 ? "1v1 Duel" : `Up to ${n} players`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                {searching ? (
                  <Button variant="outline" className="w-full" onClick={() => mmLeave.mutate()}>
                    <Loader2 className="h-4 w-4 animate-spin" /> Cancel search
                  </Button>
                ) : (
                  <Button
                    className="w-full"
                    disabled={
                      battlesDisabled ||
                      !data.arenaConfig.matchmakingEnabled ||
                      data.arenaConfig.inviteOnly ||
                      mmEnter.isPending
                    }
                    onClick={() => mmEnter.mutate()}
                  >
                    <Zap className="h-4 w-4" /> Enter Queue
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle className="text-base">Challenge Students</CardTitle>
                <CardDescription>
                  Select one opponent for a duel, or several (up to {maxLimit - 1}) for a
                  multi-player battle.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search students by name..."
                    className="pl-9"
                  />
                </div>
                <div className="max-h-[440px] space-y-2 overflow-y-auto pr-1">
                  {opponentsQuery.isLoading ? (
                    <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading students...
                    </p>
                  ) : (opponentsQuery.data?.opponents ?? []).length === 0 ? (
                    <p className="py-6 text-sm text-muted-foreground">No students found.</p>
                  ) : (
                    opponentsQuery.data!.opponents.map((o) => {
                      const selected = selectedOpponents.includes(o.studentId);
                      const noMutual = o.mutualTopicsCount === 0;
                      return (
                        <button
                          type="button"
                          key={o.studentId}
                          disabled={noMutual && !selected}
                          onClick={() => toggleOpponent(o.studentId)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors",
                            selected
                              ? "border-primary bg-accent/70"
                              : "border-border hover:bg-secondary/60",
                            noMutual && !selected && "cursor-not-allowed opacity-55"
                          )}
                        >
                          <PlayerAvatar name={o.displayName} highlight={selected} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {o.displayName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Lv.{o.academicLevel} {o.academicTitle} · {o.totalBattles} battles
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold tabular-nums text-foreground">
                              {o.globalRating}
                              {o.provisional && <span className="text-muted-foreground">?</span>}
                            </p>
                            <p
                              className={cn(
                                "text-[11px]",
                                noMutual ? "text-amber-700" : "text-muted-foreground"
                              )}
                            >
                              {noMutual ? (
                                <span className="inline-flex items-center gap-1">
                                  <Lock className="h-3 w-3" /> No shared topics
                                </span>
                              ) : (
                                `${o.mutualTopicsCount} shared topic(s)`
                              )}
                            </p>
                          </div>
                          {selected && <Check className="h-4 w-4 text-primary" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Battle Setup</CardTitle>
                <CardDescription>
                  Every player receives the same questions, order, and timer.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="inline-flex w-full rounded-xl bg-secondary p-1">
                  {(
                    [
                      { id: "direct", label: "Direct Invite" },
                      { id: "open_lobby", label: "Open Lobby" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={
                        m.id === "open_lobby" &&
                        (!data.arenaConfig.openLobbiesEnabled || data.arenaConfig.inviteOnly)
                      }
                      onClick={() => setChallengeMode(m.id)}
                      className={cn(
                        "flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-40",
                        challengeMode === m.id
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground"
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {challengeMode === "direct" ? (
                  <p className="text-xs text-muted-foreground">
                    {selectedOpponents.length === 0
                      ? "Select at least one opponent from the list."
                      : `${selectedOpponents.length + 1}-player battle. Topics shown are unlocked by every selected player.`}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <Label>Lobby size</Label>
                    <select
                      className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                      value={lobbySize}
                      onChange={(e) => setLobbySize(Number(e.target.value))}
                    >
                      {Array.from({ length: maxLimit - 1 }, (_, i) => i + 2).map((n) => (
                        <option key={n} value={n}>
                          {n} players
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label>Topic</Label>
                  <select
                    className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                    value={effectiveTopicId}
                    onChange={(e) => setTopicChoice(e.target.value)}
                    disabled={availableTopics.length === 0}
                  >
                    {availableTopics.length === 0 && <option value="">No mutual topics</option>}
                    {availableTopics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.subjectTitle} — {t.title}
                      </option>
                    ))}
                  </select>
                  {challengeMode === "direct" &&
                    selectedOpponents.length > 0 &&
                    !opponentsQuery.isFetching &&
                    availableTopics.length === 0 && (
                      <p className="text-xs text-amber-700">
                        No topic is unlocked by all selected players. Choose different opponents.
                      </p>
                    )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1">
                      <Hash className="h-3 w-3" /> Questions
                    </Label>
                    <select
                      className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                      value={effectiveQCount}
                      onChange={(e) => setQCountChoice(Number(e.target.value))}
                    >
                      {(cfg?.allowedQuestionCounts ?? [10]).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1">
                      <Timer className="h-3 w-3" /> Duration
                    </Label>
                    <select
                      className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                      value={effectiveDuration}
                      onChange={(e) => setDurationChoice(Number(e.target.value))}
                    >
                      {(cfg?.allowedDurationsSeconds ?? [300]).map((s) => (
                        <option key={s} value={s}>
                          {Math.round(s / 60)} min
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <Button
                  className="w-full"
                  disabled={
                    battlesDisabled ||
                    createChallenge.isPending ||
                    !effectiveTopicId ||
                    (challengeMode === "direct" && selectedOpponents.length === 0)
                  }
                  onClick={() => createChallenge.mutate()}
                >
                  {createChallenge.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Swords className="h-4 w-4" />
                  )}
                  {challengeMode === "direct" ? "Send Challenge" : "Create Open Lobby"}
                </Button>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* CHALLENGES */}
        <TabsContent value="challenges" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Incoming Invitations</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.incomingChallenges.length === 0 ? (
                <p className="text-sm text-muted-foreground">No pending invitations.</p>
              ) : (
                data.incomingChallenges.map((c) => (
                  <BattleRow
                    key={c.battle_id}
                    live={c}
                    currentUserId={currentUserId}
                    actions={
                      <>
                        <Button
                          size="sm"
                          disabled={joinBattle.isPending}
                          onClick={() => joinBattle.mutate(c.battle_id)}
                        >
                          <Check className="h-4 w-4" /> Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={cancelBattle.isPending}
                          onClick={() => cancelBattle.mutate(c.battle_id)}
                        >
                          <X className="h-4 w-4" /> Decline
                        </Button>
                      </>
                    }
                  />
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your Pending Challenges &amp; Lobbies</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.outgoingChallenges.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing waiting on opponents.</p>
              ) : (
                data.outgoingChallenges.map((c) => (
                  <BattleRow
                    key={c.battle_id}
                    live={c}
                    currentUserId={currentUserId}
                    actions={
                      <>
                        <Button size="sm" asChild>
                          <Link href={`/arena/battles/${c.battle_id}`}>
                            <Play className="h-4 w-4" /> Open Lobby
                          </Link>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => cancelBattle.mutate(c.battle_id)}
                        >
                          {c.host_id === currentUserId ? "Cancel" : "Leave"}
                        </Button>
                      </>
                    }
                  />
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Open Lobbies</CardTitle>
              <CardDescription>Only lobbies in topics you have unlocked are listed.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.openLobbies.length === 0 ? (
                <p className="text-sm text-muted-foreground">No open lobbies right now.</p>
              ) : (
                data.openLobbies.map((c) => (
                  <BattleRow
                    key={c.battle_id}
                    live={c}
                    currentUserId={currentUserId}
                    actions={
                      <Button
                        size="sm"
                        disabled={joinBattle.isPending || battlesDisabled}
                        onClick={() => joinBattle.mutate(c.battle_id)}
                      >
                        <Users className="h-4 w-4" /> Join
                      </Button>
                    }
                  />
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ACTIVE */}
        <TabsContent value="active">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Active Battles</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.activeBattles.length === 0 ? (
                <p className="text-sm text-muted-foreground">You have no battles in progress.</p>
              ) : (
                data.activeBattles.map((c) => (
                  <BattleRow
                    key={c.battle_id}
                    live={c}
                    currentUserId={currentUserId}
                    actions={
                      <Button size="sm" asChild>
                        <Link href={`/arena/battles/${c.battle_id}`}>
                          <Play className="h-4 w-4" /> Rejoin
                        </Link>
                      </Button>
                    }
                  />
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* HISTORY */}
        <TabsContent value="history" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Battles</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {profile.recentBattles.length === 0 ? (
                <p className="text-sm text-muted-foreground">No completed battles yet.</p>
              ) : (
                profile.recentBattles.map((r: BattleResultSummary) => {
                  const mine = r.standings.find((s) => s.uid === currentUserId);
                  const outcome =
                    r.status !== "completed"
                      ? "Void"
                      : mine?.isWinner
                        ? "Victory"
                        : mine?.isTiedForFirst
                          ? "Draw"
                          : `#${mine?.placement ?? "-"}`;
                  return (
                    <div
                      key={r.battleId}
                      className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={
                              outcome === "Victory"
                                ? "success"
                                : outcome === "Void"
                                  ? "outline"
                                  : "secondary"
                            }
                          >
                            {outcome}
                          </Badge>
                          <p className="font-semibold text-foreground">{r.topicTitle}</p>
                          <span className="text-xs text-muted-foreground">{r.subjectTitle}</span>
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {r.participantCount} players · {mine?.correctCount ?? 0}/{r.questionCount}{" "}
                          correct · {mine?.accuracyPercentage ?? 0}% ·{" "}
                          <span
                            className={cn(
                              (mine?.ratingDelta ?? 0) > 0 && "text-emerald-700",
                              (mine?.ratingDelta ?? 0) < 0 && "text-red-700"
                            )}
                          >
                            {(mine?.ratingDelta ?? 0) > 0 ? "+" : ""}
                            {mine?.ratingDelta ?? 0} rating
                          </span>{" "}
                          · {new Date(r.finalizedAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/arena/battles/${r.battleId}`}>Results</Link>
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setReportFor(r.battleId)}>
                          <Flag className="h-4 w-4" /> Report
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {reportFor && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Report a battle issue</CardTitle>
                <CardDescription>Battle {reportFor}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <select
                  className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm"
                  value={reportCategory}
                  onChange={(e) => setReportCategory(e.target.value)}
                >
                  <option value="question_issue">Question issue</option>
                  <option value="timer_sync">Timer / sync problem</option>
                  <option value="unsportsmanlike_abuse">Unsportsmanlike behaviour</option>
                  <option value="rating_dispute">Rating dispute</option>
                </select>
                <Textarea
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  placeholder="Describe what happened..."
                  rows={4}
                />
                <div className="flex gap-2">
                  <Button
                    disabled={sendReport.isPending || reportReason.trim().length < 8}
                    onClick={() => sendReport.mutate()}
                  >
                    Submit report
                  </Button>
                  <Button variant="ghost" onClick={() => setReportFor(null)}>
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* LEADERBOARDS */}
        <TabsContent value="leaderboards">
          <LeaderboardsPanel subjects={subjects} currentUserId={currentUserId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
