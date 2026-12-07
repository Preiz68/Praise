"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { doc, onSnapshot } from "firebase/firestore";
import { motion, AnimatePresence } from "motion/react";
import {
  Swords,
  Timer,
  Loader2,
  Crown,
  Check,
  ArrowLeft,
  Play,
  Users,
  Trophy,
  Target,
  Clock,
  Award,
  TrendingUp,
  TrendingDown,
  Minus,
  Lock,
  RotateCcw,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/http/client";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { QuestionRenderer, buildAnswerPayload } from "@/components/assessment/QuestionRenderer";
import { PlayerAvatar } from "@/components/arena/ArenaHub";
import { cn } from "@/lib/utils/cn";
import type {
  ActiveBattlePlayPayload,
  BattleLiveStateDoc,
  BattleParticipantStanding,
  BattleResultSummary,
  LiveParticipantTelemetry,
} from "@/types/arena";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";

function errMsg(e: unknown) {
  return e instanceof ApiClientError || e instanceof Error ? e.message : "Something went wrong.";
}

function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatSeconds(ms: number) {
  return `${(ms / 1000).toFixed(1)}s`;
}

function orderedParticipants(live: BattleLiveStateDoc): LiveParticipantTelemetry[] {
  return live.participant_ids
    .map((uid) => live.participants[uid])
    .filter((p): p is LiveParticipantTelemetry => Boolean(p));
}

/* ------------------------------ Question stage ------------------------------ */

function QuestionStage({
  question,
  index,
  total,
  disabled,
  submitting,
  onSubmit,
}: {
  question: SanitizedQuestionDTO;
  index: number;
  total: number;
  disabled: boolean;
  submitting: boolean;
  onSubmit: (payload: SubmittedAnswerPayload) => void;
}) {
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [textAnswer, setTextAnswer] = useState("");
  const [numericValue, setNumericValue] = useState("");
  const [unitValue, setUnitValue] = useState("");

  const payload = buildAnswerPayload(question, {
    selectedOptionId,
    textAnswer,
    numericValue,
    unitValue,
  });

  const submit = () => {
    if (payload && !disabled && !submitting) onSubmit(payload);
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -24 }}
      transition={{ duration: 0.18 }}
    >
      <Card>
        <CardHeader className="pb-3">
          <CardDescription className="font-semibold tabular-nums">
            Question {index + 1} of {total}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <QuestionRenderer
            question={question}
            disabled={disabled || submitting}
            selectedOptionId={selectedOptionId}
            onSelectOption={setSelectedOptionId}
            textAnswer={textAnswer}
            onChangeTextAnswer={setTextAnswer}
            numericValue={numericValue}
            onChangeNumericValue={setNumericValue}
            unitValue={unitValue}
            onChangeUnitValue={setUnitValue}
            onEnterSubmit={submit}
          />
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-xs text-muted-foreground">
              Answers lock once submitted. Correctness is revealed after the battle.
            </p>
            <Button size="lg" disabled={!payload || disabled || submitting} onClick={submit}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              Lock In Answer
            </Button>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

/* ------------------------------ Opponent progress ------------------------------ */

function ProgressRoster({
  live,
  currentUserId,
}: {
  live: BattleLiveStateDoc;
  currentUserId: string;
}) {
  const players = orderedParticipants(live);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Users className="h-4 w-4 text-primary" /> Live Progress
        </CardTitle>
        <CardDescription className="text-xs">Answers are hidden until the battle ends.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {players.map((p) => {
          const pct = Math.round((p.answeredCount / Math.max(1, live.question_count)) * 100);
          const isMe = p.uid === currentUserId;
          return (
            <div key={p.uid} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <PlayerAvatar name={p.displayName} size="sm" highlight={isMe} />
                  <span className="truncate font-medium text-foreground">
                    {isMe ? "You" : p.displayName}
                  </span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {p.finishedAt ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <Check className="h-3 w-3" /> Done
                    </span>
                  ) : (
                    `${p.answeredCount}/${live.question_count}`
                  )}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                <motion.div
                  className={cn("h-full rounded-full", isMe ? "bg-primary" : "bg-slate-500")}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

/* ------------------------------ Lobby & countdown ------------------------------ */

function PreBattleLobby({
  live,
  currentUserId,
  countdownMs,
  onLaunch,
  launching,
  onLeave,
  leaving,
}: {
  live: BattleLiveStateDoc;
  currentUserId: string;
  countdownMs: number | null;
  onLaunch: () => void;
  launching: boolean;
  onLeave: () => void;
  leaving: boolean;
}) {
  const players = orderedParticipants(live);
  const isHost = live.host_id === currentUserId;
  const isDuel = live.max_participants === 2;
  const openSlots = Math.max(0, live.max_participants - players.length);
  const inCountdown = countdownMs !== null;
  const pendingInvites = live.invited_ids.filter((id) => !live.participant_ids.includes(id)).length;

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-[#1d3c34] bg-[#0c1d19] p-5 text-slate-50 sm:p-8">
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-500/15 blur-3xl" />
        <div className="relative space-y-6">
          <div className="flex flex-wrap items-center justify-center gap-2 text-center">
            <Badge className="border-emerald-400/30 bg-emerald-500/20 text-emerald-100">
              {live.subject_title}
            </Badge>
            <span className="text-lg font-bold">{live.topic_title}</span>
          </div>
          <div className="flex flex-wrap justify-center gap-4 text-xs text-slate-400 tabular-nums">
            <span>{live.question_count} questions</span>
            <span>·</span>
            <span>{Math.round(live.duration_seconds / 60)} minutes</span>
            <span>·</span>
            <span>
              {players.length}/{live.max_participants} players
            </span>
          </div>

          {isDuel && players.length <= 2 ? (
            <div className="flex items-center justify-center gap-6 sm:gap-12">
              {[0, 1].map((slot) => {
                const p = players[slot];
                return (
                  <motion.div
                    key={slot}
                    initial={{ opacity: 0, x: slot === 0 ? -30 : 30 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="flex w-36 flex-col items-center gap-2 text-center"
                  >
                    {p ? (
                      <>
                        <PlayerAvatar name={p.displayName} size="lg" highlight={p.uid === currentUserId} />
                        <p className="truncate text-sm font-semibold">{p.displayName}</p>
                        <p className="text-[11px] text-slate-400">
                          Lv.{p.academicLevel} {p.academicTitle}
                        </p>
                        <p className="text-sm font-bold tabular-nums text-emerald-300">
                          {p.rating}
                          {p.provisional && "?"}
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="flex h-16 w-16 items-center justify-center rounded-xl border-2 border-dashed border-slate-700">
                          <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
                        </div>
                        <p className="text-sm text-slate-400">Waiting for opponent</p>
                      </>
                    )}
                  </motion.div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {players.map((p) => (
                <motion.div
                  key={p.uid}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-center"
                >
                  <PlayerAvatar name={p.displayName} highlight={p.uid === currentUserId} />
                  <p className="w-full truncate text-xs font-semibold">
                    {p.displayName}
                    {p.isHost && <Crown className="ml-1 inline h-3 w-3 text-amber-400" />}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    Lv.{p.academicLevel} {p.academicTitle}
                  </p>
                  <p className="text-xs font-bold tabular-nums text-emerald-300">
                    {p.rating}
                    {p.provisional && "?"}
                  </p>
                </motion.div>
              ))}
              {Array.from({ length: openSlots }).map((_, i) => (
                <div
                  key={`slot-${i}`}
                  className="flex min-h-[118px] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-800 text-[11px] text-slate-500"
                >
                  Open slot
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-center">
            <AnimatePresence mode="wait">
              {inCountdown ? (
                <motion.div
                  key={Math.ceil((countdownMs ?? 0) / 1000)}
                  initial={{ scale: 1.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.6, opacity: 0 }}
                  className="flex flex-col items-center"
                >
                  <span className="text-6xl font-black tabular-nums text-white">
                    {Math.max(1, Math.ceil((countdownMs ?? 0) / 1000))}
                  </span>
                  <span className="mt-1 text-xs uppercase tracking-widest text-slate-400">
                    Battle starting
                  </span>
                </motion.div>
              ) : (
                <motion.div
                  key="vs"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex items-center gap-2 text-sm text-slate-400"
                >
                  <Swords className="h-4 w-4" />
                  {pendingInvites > 0
                    ? `Waiting for ${pendingInvites} invited player(s) to respond`
                    : "Waiting for players to join"}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {!inCountdown && (
        <div className="flex flex-wrap justify-center gap-3">
          {isHost && players.length >= 2 && (
            <Button size="lg" disabled={launching} onClick={onLaunch}>
              {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Start Battle Now ({players.length} players)
            </Button>
          )}
          <Button variant="outline" size="lg" disabled={leaving} onClick={onLeave}>
            {isHost ? "Cancel Challenge" : "Leave Lobby"}
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Results ------------------------------ */

function DeltaChip({ value }: { value: number }) {
  const Icon = value > 0 ? TrendingUp : value < 0 ? TrendingDown : Minus;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 font-semibold tabular-nums",
        value > 0 && "text-emerald-600",
        value < 0 && "text-red-600",
        value === 0 && "text-muted-foreground"
      )}
    >
      <Icon className="h-3 w-3" />
      {value > 0 ? "+" : ""}
      {value}
    </span>
  );
}

function ResultsScreen({
  result,
  currentUserId,
}: {
  result: BattleResultSummary;
  currentUserId: string;
}) {
  const me = result.standings.find((s) => s.uid === currentUserId);
  const isVoid = result.status !== "completed";
  const headline = isVoid
    ? result.status === "cancelled_by_admin"
      ? "Battle Voided"
      : "No Contest"
    : me?.isWinner
      ? "Victory"
      : me?.isTiedForFirst
        ? "Draw"
        : me
          ? `Placed #${me.placement}`
          : "Battle Complete";

  const reasonText: Record<BattleResultSummary["winReason"], string> = {
    correct_count: "Decided by most correct answers",
    accuracy: "Decided by higher accuracy",
    speed_tiebreak: "Correct answers & accuracy tied — decided by completion time",
    draw: "Identical results — draw",
    void: "No rating changes applied",
  };

  const isDuel = result.standings.length === 2;
  const rows: { label: string; render: (s: BattleParticipantStanding) => React.ReactNode }[] = [
    { label: "Placement", render: (s) => (s.isTiedForFirst ? "Tied 1st" : `#${s.placement}`) },
    { label: "Correct answers", render: (s) => `${s.correctCount} / ${s.totalQuestions}` },
    { label: "Incorrect answers", render: (s) => s.incorrectCount },
    { label: "Accuracy", render: (s) => `${s.accuracyPercentage}%` },
    {
      label: "Avg response time",
      render: (s) => (s.avgResponseTimeMs > 0 ? formatSeconds(s.avgResponseTimeMs) : "—"),
    },
    { label: "Completion time", render: (s) => formatClock(s.completionTimeMs) },
    { label: "Global rating", render: (s) => <DeltaChip value={s.ratingDelta} /> },
    { label: "Subject rating", render: (s) => <DeltaChip value={s.subjectRatingDelta} /> },
    { label: "Topic rating", render: (s) => <DeltaChip value={s.topicRatingDelta} /> },
  ];

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn(
          "relative overflow-hidden rounded-2xl border p-8 text-center",
          me?.isWinner
            ? "border-amber-400/40 bg-gradient-to-b from-amber-500/15 to-slate-950 text-white"
            : "border-slate-800 bg-slate-950 text-white"
        )}
      >
        {me?.isWinner && (
          <Trophy className="mx-auto mb-3 h-12 w-12 text-amber-400 drop-shadow-[0_0_18px_rgba(251,191,36,0.5)]" />
        )}
        <h1 className="text-4xl font-black tracking-tight">{headline}</h1>
        <p className="mt-2 text-sm text-slate-400">
          {result.subjectTitle} · {result.topicTitle} · {result.participantCount} players
        </p>
        <p className="mt-1 text-xs text-slate-500">{reasonText[result.winReason]}</p>
        {result.voidReason && <p className="mt-2 text-xs text-amber-300">{result.voidReason}</p>}
        {me && !isVoid && (
          <div className="mt-5 flex justify-center gap-8 text-sm">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Rating</p>
              <p className="text-2xl font-bold tabular-nums">
                {me.ratingAfter}{" "}
                <span className="text-base">
                  <DeltaChip value={me.ratingDelta} />
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Accuracy</p>
              <p className="text-2xl font-bold tabular-nums">{me.accuracyPercentage}%</p>
            </div>
          </div>
        )}
      </motion.div>

      {!isDuel && result.standings.length > 2 && (
        <div className="grid grid-cols-3 items-end gap-3">
          {[1, 0, 2].map((idx) => {
            const s = result.standings[idx];
            if (!s) return <div key={idx} />;
            const heights = ["h-32", "h-24", "h-20"];
            return (
              <div key={s.uid} className="flex flex-col items-center gap-2">
                <PlayerAvatar name={s.displayName} highlight={s.uid === currentUserId} />
                <p className="w-full truncate text-center text-xs font-semibold">{s.displayName}</p>
                <div
                  className={cn(
                    "flex w-full items-start justify-center rounded-t-xl pt-2 text-lg font-black text-white",
                    heights[idx],
                    idx === 0 ? "bg-amber-500" : idx === 1 ? "bg-slate-400" : "bg-orange-700"
                  )}
                >
                  {s.isTiedForFirst ? "1=" : s.placement}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Performance Comparison</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="py-2 pr-3 text-left font-medium text-muted-foreground">Performance</th>
                {result.standings.map((s) => (
                  <th key={s.uid} className="px-3 py-2 text-right font-semibold">
                    <span className={cn(s.uid === currentUserId && "text-primary")}>
                      {s.uid === currentUserId ? "You" : s.displayName}
                    </span>
                    {(s.isWinner || s.isTiedForFirst) && !isVoid && (
                      <Crown className="ml-1 inline h-3.5 w-3.5 text-amber-500" />
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-3 text-muted-foreground">{row.label}</td>
                  {result.standings.map((s) => (
                    <td key={s.uid} className="px-3 py-2 text-right tabular-nums">
                      {row.render(s)}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td className="py-2 pr-3 text-muted-foreground">Result</td>
                {result.standings.map((s) => (
                  <td key={s.uid} className="px-3 py-2 text-right">
                    <Badge
                      variant={
                        isVoid ? "outline" : s.isWinner ? "success" : s.isTiedForFirst ? "secondary" : "outline"
                      }
                    >
                      {isVoid ? "Void" : s.isWinner ? "Winner" : s.isTiedForFirst ? "Draw" : "Defeated"}
                    </Badge>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {me && me.earnedAchievements.length > 0 && (
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}>
          <Card className="border-amber-300 bg-amber-50/60">
            <CardContent className="flex items-center gap-3 py-4">
              <Award className="h-6 w-6 text-amber-600" />
              <div>
                <p className="text-sm font-semibold text-amber-900">New achievements unlocked</p>
                <p className="text-xs text-amber-800">
                  {me.earnedAchievements.map((c) => c.replace(/_/g, " ")).join(" · ")}
                </p>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      <div className="flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href={`/arena?tab=find${isDuel ? `&opponent=${result.standings.find((s) => s.uid !== currentUserId)?.uid ?? ""}` : ""}`}>
            <RotateCcw className="h-4 w-4" /> {isDuel ? "Rematch" : "New Battle"}
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/arena">Back to Arena</Link>
        </Button>
        <Button variant="ghost" asChild>
          <Link href="/arena/profile/me">My Profile</Link>
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------ Main runner ------------------------------ */

export function BattleArenaRunner({
  battleId,
  currentUserId,
}: {
  battleId: string;
  currentUserId: string;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const clockOffsetRef = useRef(0);
  const [nowMs, setNowMs] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const stateQuery = useQuery({
    queryKey: ["arena", "battle", battleId],
    queryFn: async () => {
      const t0 = Date.now();
      const res = await apiFetch<ActiveBattlePlayPayload>(`/api/arena/battles/${battleId}`);
      const t1 = Date.now();
      clockOffsetRef.current = Date.parse(res.serverNow) - (t0 + t1) / 2;
      return res;
    },
    refetchInterval: (q) => {
      const st = q.state.data?.liveState.status;
      if (!st) return 2000;
      if (st === "completed" || st === "expired_void" || st === "cancelled_by_admin" || st === "declined")
        return false;
      return 2000;
    },
  });

  // Firestore realtime listener (best effort) — triggers immediate REST re-sync on change.
  useEffect(() => {
    let unsub: (() => void) | undefined;
    try {
      unsub = onSnapshot(
        doc(getFirebaseClientDb(), "battle_live_states", battleId),
        () => {
          void qc.invalidateQueries({ queryKey: ["arena", "battle", battleId] });
        },
        () => {
          /* Permission or connectivity errors fall back to REST polling */
        }
      );
    } catch {
      unsub = undefined;
    }
    return () => unsub?.();
  }, [battleId, qc]);

  // Server-anchored ticking clock
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now() + clockOffsetRef.current), 200);
    return () => window.clearInterval(id);
  }, []);

  const data = stateQuery.data;
  const live = data?.liveState;
  const startsMs = live?.battle_starts_at ? Date.parse(live.battle_starts_at) : null;
  const endsMs = live?.battle_ends_at ? Date.parse(live.battle_ends_at) : null;

  // Refresh exactly when the countdown elapses / timer expires
  const lastBoundaryRef = useRef<string>("");
  useEffect(() => {
    if (!live || !nowMs) return;
    let boundary = "";
    if (startsMs && nowMs >= startsMs && data?.questions.length === 0) boundary = "start";
    if (endsMs && nowMs >= endsMs + 500) boundary = "end";
    if (boundary && lastBoundaryRef.current !== `${boundary}-${Math.floor(nowMs / 3000)}`) {
      lastBoundaryRef.current = `${boundary}-${Math.floor(nowMs / 3000)}`;
      void stateQuery.refetch();
    }
  }, [nowMs, live, startsMs, endsMs, data?.questions.length, stateQuery]);

  const submitted = useMemo(() => new Set(data?.mySubmittedQuestionIds ?? []), [data]);
  const currentQuestionIndex = data
    ? data.questions.findIndex((q) => !submitted.has(q.id))
    : -1;
  const currentQuestion = currentQuestionIndex >= 0 ? data!.questions[currentQuestionIndex] : null;

  const submitMutation = useMutation({
    mutationFn: (vars: { questionId: string; answer: SubmittedAnswerPayload }) =>
      apiFetch<{ battleCompleted: boolean }>(`/api/arena/battles/${battleId}/submit`, {
        method: "POST",
        body: JSON.stringify({
          questionId: vars.questionId,
          answer: vars.answer,
          idempotencyKey: `${battleId}-${vars.questionId}`.slice(0, 120),
        }),
      }),
    onMutate: () => setSubmitError(null),
    onSuccess: () => void stateQuery.refetch(),
    onError: (e) => {
      setSubmitError(errMsg(e));
      void stateQuery.refetch();
    },
  });

  const launchMutation = useMutation({
    mutationFn: () => apiFetch(`/api/arena/challenges/${battleId}/launch`, { method: "POST" }),
    onSuccess: () => void stateQuery.refetch(),
    onError: (e) => setSubmitError(errMsg(e)),
  });

  const leaveMutation = useMutation({
    mutationFn: () => apiFetch(`/api/arena/challenges/${battleId}/cancel`, { method: "POST" }),
    onSuccess: () => router.push("/arena"),
    onError: (e) => setSubmitError(errMsg(e)),
  });

  if (stateQuery.isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Connecting to battle...
      </div>
    );
  }

  if (stateQuery.isError || !data || !live) {
    return (
      <Card>
        <CardContent className="space-y-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">{errMsg(stateQuery.error)}</p>
          <Button asChild variant="outline">
            <Link href="/arena">
              <ArrowLeft className="h-4 w-4" /> Back to Arena
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const isParticipant = live.participant_ids.includes(currentUserId);

  const header = (
    <div className="mb-5 flex items-center justify-between">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/arena">
          <ArrowLeft className="h-4 w-4" /> Arena
        </Link>
      </Button>
      <Badge variant="outline" className="capitalize">
        {live.mode.replace("_", " ")} · {live.participant_ids.length} players
      </Badge>
    </div>
  );

  const errorBanner = submitError && (
    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {submitError}
    </div>
  );

  // Results
  if (data.result) {
    return (
      <div>
        {header}
        <ResultsScreen result={data.result} currentUserId={currentUserId} />
      </div>
    );
  }

  if (live.status === "declined" || live.status === "cancelled_by_admin") {
    return (
      <div>
        {header}
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            This battle was {live.status === "declined" ? "cancelled or declined" : "cancelled by an administrator"}.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (live.status === "completed" || live.status === "expired_void") {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Calculating results...
      </div>
    );
  }

  // Lobby / invite / countdown
  const inCountdown = live.status === "countdown" && startsMs !== null && nowMs < startsMs;
  if (live.status === "pending_invite" || live.status === "lobby" || inCountdown || !nowMs) {
    return (
      <div>
        {header}
        {errorBanner}
        {!isParticipant && live.invited_ids.includes(currentUserId) ? (
          <Card>
            <CardContent className="py-8 text-center">
              <p className="mb-4 text-sm text-muted-foreground">
                You have been invited to this battle.
              </p>
              <Button
                onClick={() =>
                  apiFetch(`/api/arena/challenges/${battleId}/join`, { method: "POST" })
                    .then(() => stateQuery.refetch())
                    .catch((e) => setSubmitError(errMsg(e)))
                }
              >
                <Swords className="h-4 w-4" /> Accept Challenge
              </Button>
            </CardContent>
          </Card>
        ) : (
          <PreBattleLobby
            live={live}
            currentUserId={currentUserId}
            countdownMs={inCountdown && startsMs ? startsMs - nowMs : null}
            onLaunch={() => launchMutation.mutate()}
            launching={launchMutation.isPending}
            onLeave={() => leaveMutation.mutate()}
            leaving={leaveMutation.isPending}
          />
        )}
      </div>
    );
  }

  // Active battle
  const remainingMs = endsMs ? endsMs - nowMs : 0;
  const totalMs = live.duration_seconds * 1000;
  const timePct = Math.max(0, Math.min(100, (remainingMs / Math.max(1, totalMs)) * 100));
  const timeUp = remainingMs <= 0;
  const myAnswered = data.mySubmittedCount;
  const allDone = data.questions.length > 0 && currentQuestionIndex === -1;

  return (
    <div>
      {header}
      {errorBanner}

      <div className="sticky top-0 z-30 -mx-4 mb-5 border-b border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{live.topic_title}</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              Submitted {myAnswered}/{live.question_count}
            </p>
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-lg font-bold tabular-nums",
              remainingMs < 30_000 ? "bg-red-100 text-red-700" : "bg-secondary text-foreground"
            )}
            aria-live="polite"
          >
            <Timer className="h-4 w-4" />
            {formatClock(remainingMs)}
          </div>
        </div>
        <Progress value={timePct} className="mt-2 h-1" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div>
          {!isParticipant ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                You are spectating as an administrator. Questions are hidden.
              </CardContent>
            </Card>
          ) : timeUp ? (
            <Card>
              <CardContent className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
                <Clock className="h-5 w-5" /> Time is up. Finalizing results...
              </CardContent>
            </Card>
          ) : allDone ? (
            <Card>
              <CardContent className="space-y-3 py-12 text-center">
                <Check className="mx-auto h-10 w-10 text-emerald-600" />
                <p className="font-semibold text-foreground">All answers locked in</p>
                <p className="text-sm text-muted-foreground">
                  Waiting for other players to finish or for the timer to expire.
                </p>
              </CardContent>
            </Card>
          ) : currentQuestion ? (
            <AnimatePresence mode="wait">
              <QuestionStage
                key={currentQuestion.id}
                question={currentQuestion}
                index={currentQuestionIndex}
                total={data.questions.length}
                disabled={timeUp}
                submitting={submitMutation.isPending}
                onSubmit={(answer) =>
                  submitMutation.mutate({ questionId: currentQuestion.id, answer })
                }
              />
            </AnimatePresence>
          ) : (
            <Card>
              <CardContent className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" /> Loading questions...
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <ProgressRoster live={live} currentUserId={currentUserId} />
          <Card>
            <CardContent className="space-y-2 py-4 text-xs text-muted-foreground">
              <p className="flex items-center gap-2">
                <Target className="h-3.5 w-3.5 text-primary" /> Most correct answers wins
              </p>
              <p className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-primary" /> Speed only breaks exact ties
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
