"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Clock,
  RotateCcw,
  Award,
  Loader2,
  Unlock,
  Target,
  CornerDownLeft,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AnimatedQuestionTransition,
  AnimatedScoreValue,
  FadeSlideIn,
} from "@/components/motion/MotionPrimitives";
import { QuestionRenderer } from "@/components/assessment/QuestionRenderer";
import { useActiveHeartbeat } from "@/hooks/useActiveHeartbeat";
import { useQuestionAnswerState } from "@/hooks/useQuestionAnswerState";
import { apiFetch } from "@/lib/http/client";
import { cn } from "@/lib/utils/cn";
import { formatDuration, formatPercent } from "@/lib/utils/format";
import type { AnswerVerificationResult, SanitizedQuestionDTO } from "@/types/domain";

interface InitialSession {
  attemptId: string;
  resumed: boolean;
  status: string;
  attemptNumber: number;
  totalAllocatedSeconds?: number;
  deadlineAt?: string | null;
  serverNow?: string;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  incorrectCount: number;
  scorePercentage: number;
  activeDurationSeconds: number;
  topic: {
    id: string;
    title: string;
    subjectId: string;
    masteryThreshold: number;
    subjectTitle: string;
  } | null;
  questions: SanitizedQuestionDTO[];
  responses: { questionId: string; isCorrect: boolean; answeredAt: string }[];
}

export function AssessmentRunner({ topicId }: { topicId: string }) {
  const [session, setSession] = useState<InitialSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [currentIndex, setCurrentIndex] = useState(0);
  const {
    selectedOptionId,
    setSelectedOptionId,
    textAnswer,
    setTextAnswer,
    numericValue,
    setNumericValue,
    unitValue,
    setUnitValue,
    resetAnswerInputs,
    getPayloadForQuestion,
  } = useQuestionAnswerState();

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<AnswerVerificationResult | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [questionElapsedSeconds, setQuestionElapsedSeconds] = useState(0);
  const [outcomeByQuestionId, setOutcomeByQuestionId] = useState<Record<string, boolean>>({});
  const clockOffsetRef = useRef<number>(0);
  const expireTriggeredRef = useRef<boolean>(false);
  const questionStartRef = useRef<number>(0);
  const idempotencyKeyRef = useRef<string>("");

  const applyLoadedSession = useCallback(
    (data: InitialSession) => {
      setSession(data);
      setElapsedSeconds(data.activeDurationSeconds ?? 0);
      setQuestionElapsedSeconds(0);
      expireTriggeredRef.current = false;

      if (data.serverNow) {
        clockOffsetRef.current = Date.parse(data.serverNow) - Date.now();
      }
      if (data.deadlineAt) {
        const rem = Math.max(
          0,
          Math.ceil((Date.parse(data.deadlineAt) - (Date.now() + clockOffsetRef.current)) / 1000)
        );
        setRemainingSeconds(rem);
      } else {
        setRemainingSeconds(null);
      }

      const outcomes: Record<string, boolean> = {};
      for (const r of data.responses ?? []) {
        outcomes[r.questionId] = r.isCorrect;
      }
      setOutcomeByQuestionId(outcomes);

      const answeredSet = new Set((data.responses ?? []).map((r) => r.questionId));
      const firstUnanswered = (data.questions ?? []).findIndex((q) => !answeredSet.has(q.id));
      setCurrentIndex(firstUnanswered >= 0 ? firstUnanswered : 0);
      resetAnswerInputs();
      setSubmitError(null);
      setLastFeedback(null);
      questionStartRef.current = Date.now();
      idempotencyKeyRef.current = crypto.randomUUID();
    },
    [resetAnswerInputs]
  );

  const startSession = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLastFeedback(null);
    try {
      const data = await apiFetch<InitialSession>("/api/assessments/start", {
        method: "POST",
        body: JSON.stringify({ topicId }),
      });
      applyLoadedSession(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load assessment.");
    } finally {
      setLoading(false);
    }
  }, [topicId, applyLoadedSession]);

  useEffect(() => {
    let active = true;
    apiFetch<InitialSession>("/api/assessments/start", {
      method: "POST",
      body: JSON.stringify({ topicId }),
    })
      .then((data) => {
        if (active) applyLoadedSession(data);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Unable to load assessment.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [topicId, applyLoadedSession]);

  const isCompleted = session?.status === "completed";

  useActiveHeartbeat({
    enabled: Boolean(session && !isCompleted),
    subjectId: session?.topic?.subjectId ?? null,
    topicId,
    attemptId: session?.attemptId ?? null,
  });

  useEffect(() => {
    if (!session || isCompleted) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setElapsedSeconds((prev) => prev + 1);
        setQuestionElapsedSeconds((prev) => prev + 1);
      }
      if (session.deadlineAt) {
        const rem = Math.max(
          0,
          Math.ceil(
            (Date.parse(session.deadlineAt) - (Date.now() + clockOffsetRef.current)) / 1000
          )
        );
        setRemainingSeconds(rem);
        if (rem <= 0 && !expireTriggeredRef.current) {
          expireTriggeredRef.current = true;
          apiFetch<AnswerVerificationResult>(`/api/assessments/${session.attemptId}/expire`, {
            method: "POST",
          })
            .then((res) => {
              setSession((prev) =>
                prev
                  ? {
                      ...prev,
                      status: "completed",
                      answeredCount: res.answeredCount,
                      correctCount: res.correctCount,
                      incorrectCount: res.incorrectCount,
                      scorePercentage: res.scorePercentage,
                    }
                  : null
              );
              setLastFeedback(res);
            })
            .catch(() => {});
        }
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [session, isCompleted]);

  const currentQuestion = useMemo(() => {
    if (!session) return null;
    return session.questions[currentIndex] ?? null;
  }, [session, currentIndex]);

  const resetInputs = useCallback(() => {
    resetAnswerInputs();
    setSubmitError(null);
    setLastFeedback(null);
    setQuestionElapsedSeconds(0);
    questionStartRef.current = Date.now();
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [resetAnswerInputs]);

  const handleVerifySubmit = useCallback(async () => {
    if (!session || !currentQuestion || submitting || lastFeedback) return;

    const payload = getPayloadForQuestion(currentQuestion);
    if (!payload) {
      setSubmitError("Please provide an answer before submitting.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    const timeSpentSeconds = Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000));

    try {
      const result = await apiFetch<AnswerVerificationResult>(
        `/api/assessments/${session.attemptId}/submit`,
        {
          method: "POST",
          body: JSON.stringify({
            questionId: currentQuestion.id,
            idempotencyKey: idempotencyKeyRef.current,
            timeSpentSeconds,
            answer: payload,
          }),
        }
      );

      setLastFeedback(result);
      setOutcomeByQuestionId((prev) => ({
        ...prev,
        [currentQuestion.id]: result.isCorrect,
      }));
      setSession((prev) =>
        prev
          ? {
              ...prev,
              status: result.completed ? "completed" : result.attemptStatus,
              answeredCount: result.answeredCount,
              correctCount: result.correctCount,
              incorrectCount: result.incorrectCount,
              scorePercentage: result.scorePercentage,
            }
          : prev
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Network error while verifying answer. Your progress is safe; please retry."
      );
    } finally {
      setSubmitting(false);
    }
  }, [session, currentQuestion, submitting, lastFeedback, getPayloadForQuestion]);

  const handleNextQuestion = useCallback(() => {
    if (!session) return;
    if (currentIndex + 1 < session.questions.length) {
      setCurrentIndex((prev) => prev + 1);
      resetInputs();
    }
  }, [session, currentIndex, resetInputs]);

  // Keyboard shortcuts for fast, accessible MCQ selection & progression
  useEffect(() => {
    if (!session || isCompleted || !currentQuestion) return;

    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (e.key === "Enter" && !isTyping) {
        if (lastFeedback) {
          e.preventDefault();
          handleNextQuestion();
        } else if (!submitting && currentQuestion?.question_type === "mcq" && selectedOptionId) {
          e.preventDefault();
          handleVerifySubmit();
        }
        return;
      }

      if (!isTyping && !lastFeedback && !submitting && currentQuestion?.question_type === "mcq") {
        const key = e.key.toUpperCase();
        const byLabel = currentQuestion.options.find((o) => o.option_label.toUpperCase() === key);
        if (byLabel) {
          e.preventDefault();
          setSelectedOptionId(byLabel.id);
          return;
        }
        const num = Number(e.key);
        if (Number.isInteger(num) && num >= 1 && num <= currentQuestion.options.length) {
          e.preventDefault();
          setSelectedOptionId(currentQuestion.options[num - 1]!.id);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    session,
    isCompleted,
    currentQuestion,
    lastFeedback,
    submitting,
    selectedOptionId,
    setSelectedOptionId,
    handleNextQuestion,
    handleVerifySubmit,
  ]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-3 w-full rounded-full" />
        <Skeleton className="h-[360px] w-full rounded-2xl" />
      </div>
    );
  }

  if (loadError || !session) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CardTitle>Assessment Unavailable</CardTitle>
          <CardDescription>{loadError ?? "Could not start this assessment."}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/subjects">
              <ArrowLeft className="h-4 w-4" />
              Back to Subjects
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const threshold = session.topic?.masteryThreshold ?? 90;

  if (isCompleted) {
    const qualified = session.scorePercentage >= threshold;
    return (
      <FadeSlideIn className="mx-auto max-w-2xl space-y-6">
        <Card className="overflow-hidden shadow-[var(--shadow-elevated)]">
          <div
            className={cn(
              "border-b px-6 py-5",
              qualified
                ? "border-emerald-200/80 bg-emerald-50/60"
                : "border-amber-200/80 bg-amber-50/60"
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={qualified ? "success" : "warning"}>
                {qualified ? `Mastery Qualified (≥ ${threshold}%)` : `Below Mastery (< ${threshold}%)`}
              </Badge>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                Attempt #{session.attemptNumber}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-foreground">
              {session.topic?.title ?? "Topic Assessment"} Complete
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{session.topic?.subjectTitle}</p>
          </div>

          <CardContent className="space-y-6 pt-6">
            {/* Score Gauge vs Mastery Threshold */}
            <div className="space-y-2 rounded-xl border border-border bg-secondary/35 p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                  Latest Attempt Score
                </span>
                <span
                  className={cn(
                    "text-2xl font-bold tabular-nums",
                    qualified ? "text-emerald-700" : "text-amber-700"
                  )}
                >
                  {formatPercent(session.scorePercentage)}
                </span>
              </div>
              <Progress
                value={session.scorePercentage}
                thresholdMarker={threshold}
                className="h-2.5"
                indicatorClassName={qualified ? "bg-emerald-600" : "bg-amber-500"}
              />
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>0%</span>
                <span className="font-medium text-foreground">{threshold}% mastery threshold</span>
                <span>100%</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">Correct</p>
                <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
                  {session.correctCount} / {session.totalQuestions}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">Incorrect</p>
                <p className="mt-1 text-xl font-bold text-red-700 tabular-nums">
                  {session.incorrectCount}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3.5">
                <p className="text-xs text-muted-foreground">Active Time</p>
                <p className="mt-1 text-xl font-bold text-foreground tabular-nums">
                  {formatDuration(elapsedSeconds)}
                </p>
              </div>
            </div>

            {qualified ? (
              <Alert variant="success" className="flex items-start gap-3">
                <Award className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                <div>
                  <p className="font-semibold">Topic Mastery Achieved!</p>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    Your latest completed attempt meets the {threshold}% requirement. Any next topic
                    unlocked is now permanently accessible.
                  </p>
                </div>
              </Alert>
            ) : (
              <Alert variant="warning">
                <p className="font-semibold">Score below {threshold}% mastery threshold</p>
                <p className="mt-0.5 text-xs leading-relaxed">
                  You can retake this assessment immediately. Any topics you already unlocked
                  previously remain permanently open.
                </p>
              </Alert>
            )}

            {lastFeedback?.unlockedNextTopicId && (
              <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-sm font-medium text-emerald-950">
                <Unlock className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>Next topic permanently unlocked!</span>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-1">
              {lastFeedback?.unlockedNextTopicId && (
                <Button size="lg" asChild>
                  <Link href={`/topics/${lastFeedback.unlockedNextTopicId}/assess`}>
                    Start Next Topic
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              )}
              <Button
                size="lg"
                variant={qualified ? "outline" : "default"}
                onClick={startSession}
              >
                <RotateCcw className="h-4 w-4" />
                Retake Assessment
              </Button>
              <Button size="lg" variant="ghost" asChild>
                <Link href="/subjects">Return to Curriculum</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </FadeSlideIn>
    );
  }

  const progressPercent = Math.round((session.answeredCount / session.totalQuestions) * 100);
  const scoreMeetsTarget = session.scorePercentage >= threshold;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Sticky Top Status Bar */}
      <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/90 bg-card/95 px-5 py-3.5 shadow-[var(--shadow-surface)] backdrop-blur-md">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link
              href="/subjects"
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              Curriculum
            </Link>
            <span>·</span>
            <span className="truncate">{session.topic?.subjectTitle}</span>
          </div>
          <h1 className="truncate text-base sm:text-lg font-semibold tracking-[-0.015em] text-foreground">
            {session.topic?.title}
          </h1>
        </div>

        <div className="flex items-center gap-2.5 text-sm">
          <div className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-secondary/60 px-2.5 py-1.5 text-xs font-medium text-muted-foreground">
            <Target className="h-3.5 w-3.5 text-primary" />
            <span>≥ {threshold}%</span>
          </div>
          <div
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium",
              remainingSeconds !== null && remainingSeconds <= 30
                ? "border-red-300 bg-red-50 text-red-700"
                : "border-border/80 bg-secondary/60 text-muted-foreground"
            )}
            title={
              remainingSeconds !== null
                ? "Server-authoritative countdown remaining"
                : "Elapsed active study time"
            }
          >
            <Clock className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              {remainingSeconds !== null
                ? `${formatDuration(remainingSeconds)} left`
                : formatDuration(elapsedSeconds)}
            </span>
          </div>
          <div
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs sm:text-sm font-semibold tabular-nums transition-colors",
              session.answeredCount === 0
                ? "border-border bg-secondary text-foreground"
                : scoreMeetsTarget
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
            )}
          >
            Score: <AnimatedScoreValue value={formatPercent(session.scorePercentage)} />
          </div>
        </div>
      </div>

      {/* Progress Indicator + Segmented Question Tracker */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
          <span className="tabular-nums">
            Question <strong className="text-foreground">{currentIndex + 1}</strong> of{" "}
            {session.totalQuestions}
            {currentQuestion?.allocated_seconds ? (
              <span
                className={cn(
                  "ml-2 inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px]",
                  questionElapsedSeconds > currentQuestion.allocated_seconds
                    ? "bg-amber-100 text-amber-800"
                    : "bg-secondary text-muted-foreground"
                )}
              >
                Target {currentQuestion.allocated_seconds}s · {questionElapsedSeconds}s
              </span>
            ) : null}
          </span>
          <span className="tabular-nums">
            <span className="text-emerald-700">{session.correctCount} correct</span>
            {" · "}
            <span className="text-red-700">{session.incorrectCount} incorrect</span>
          </span>
        </div>

        {session.questions.length <= 25 ? (
          <div className="flex gap-1.5" aria-label="Question progress tracker">
            {session.questions.map((q, idx) => {
              const outcome = outcomeByQuestionId[q.id];
              const isCurrent = idx === currentIndex;
              return (
                <div
                  key={q.id}
                  title={`Question ${idx + 1}`}
                  className={cn(
                    "h-2 flex-1 rounded-full transition-all duration-300",
                    outcome === true
                      ? "bg-emerald-500"
                      : outcome === false
                        ? "bg-red-500"
                        : isCurrent
                          ? "bg-primary ring-2 ring-primary/25"
                          : "bg-slate-200/90"
                  )}
                />
              );
            })}
          </div>
        ) : (
          <Progress value={progressPercent} />
        )}
      </div>

      {/* Question Card */}
      {currentQuestion && (
        <AnimatedQuestionTransition questionKey={currentQuestion.id}>
          <Card className="shadow-[var(--shadow-elevated)]">
            <CardContent className="space-y-6 pt-6">
              <QuestionRenderer
                question={currentQuestion}
                disabled={submitting || Boolean(lastFeedback)}
                selectedOptionId={selectedOptionId}
                onSelectOption={setSelectedOptionId}
                textAnswer={textAnswer}
                onChangeTextAnswer={setTextAnswer}
                numericValue={numericValue}
                onChangeNumericValue={setNumericValue}
                unitValue={unitValue}
                onChangeUnitValue={setUnitValue}
                onEnterSubmit={handleVerifySubmit}
              />

              {submitError && <Alert variant="destructive">{submitError}</Alert>}

              {/* RULE B: Immediate correct/incorrect feedback ONLY — NEVER reveal the correct answer */}
              <div aria-live="polite">
                {lastFeedback && (
                  <Alert variant={lastFeedback.isCorrect ? "success" : "destructive"}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 font-semibold">
                        {lastFeedback.isCorrect ? (
                          <>
                            <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                            <span>Correct!</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-5 w-5 text-red-700" />
                            <span>Incorrect</span>
                          </>
                        )}
                      </div>
                      <span className="text-xs font-semibold tabular-nums">
                        Current Score: {formatPercent(lastFeedback.scorePercentage)}
                      </span>
                    </div>
                  </Alert>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
                <p className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground">
                  {currentQuestion.question_type === "mcq" && !lastFeedback ? (
                    <>
                      <span>Press</span>
                      <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                        A–D
                      </kbd>
                      <span>to select,</span>
                      <kbd className="inline-flex items-center gap-0.5 rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                        Enter <CornerDownLeft className="h-2.5 w-2.5" />
                      </kbd>
                      <span>to submit</span>
                    </>
                  ) : lastFeedback ? (
                    <>
                      <span>Press</span>
                      <kbd className="inline-flex items-center gap-0.5 rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                        Enter <CornerDownLeft className="h-2.5 w-2.5" />
                      </kbd>
                      <span>for next question</span>
                    </>
                  ) : (
                    <span>Press Enter to submit your response</span>
                  )}
                </p>

                <div className="ml-auto flex gap-3">
                  {!lastFeedback ? (
                    <Button size="lg" onClick={handleVerifySubmit} disabled={submitting}>
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {submitting ? "Verifying..." : "Submit & Verify"}
                    </Button>
                  ) : (
                    <Button size="lg" onClick={handleNextQuestion}>
                      Next Question
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </AnimatedQuestionTransition>
      )}
    </div>
  );
}
