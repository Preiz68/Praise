"use client";

import React, { Suspense, useCallback, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  Play,
  CheckCircle2,
  XCircle,
  ArrowRight,
  RotateCcw,
  Loader2,
  Info,
  AlertTriangle,
  LogOut,
  WifiOff,
  HardDriveDownload,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QuestionRenderer } from "@/components/assessment/QuestionRenderer";
import { useActiveHeartbeat } from "@/hooks/useActiveHeartbeat";
import { useInactivityTimeout } from "@/hooks/useInactivityTimeout";
import { useQuizLeaveGuard } from "@/hooks/useQuizLeaveGuard";
import { useQuestionAnswerState } from "@/hooks/useQuestionAnswerState";
import {
  platformQueryKeys,
  usePracticeCatalogQuery,
  usePracticeHistoryQuery,
} from "@/hooks/queries/usePlatformQueries";
import { apiFetch } from "@/lib/http/client";
import { formatPercent } from "@/lib/utils/format";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { OfflinePracticeRunner } from "@/components/offline/OfflinePracticeRunner";
import type { SanitizedQuestionDTO } from "@/types/domain";

interface PracticeSession {
  attemptId: string;
  status: string;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  incorrectCount: number;
  scorePercentage: number;
  questions: SanitizedQuestionDTO[];
}

interface PracticeSubmitResponse {
  alreadyRecorded: boolean;
  isCorrect: boolean;
  attemptStatus: string;
  answeredCount: number;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  scorePercentage: number;
  completed: boolean;
}

function PracticePageContent() {
  const searchParams = useSearchParams();
  const querySubjectId = searchParams.get("subjectId") ?? "";
  const queryClient = useQueryClient();
  const { isOffline } = useOnlineStatus();
  const [practiceSource, setPracticeSource] = useState<"auto" | "online" | "offline">("auto");
  const catalogQuery = usePracticeCatalogQuery();
  const historyQuery = usePracticeHistoryQuery();

  const subjects = catalogQuery.data?.subjects ?? [];
  const topics = catalogQuery.data?.topics ?? [];
  const history = historyQuery.data?.attempts ?? [];

  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const matchedQuerySubject =
    querySubjectId && subjects.some((s) => s.id === querySubjectId) ? querySubjectId : "";
  const effectiveSubjectId = selectedSubjectId || matchedQuerySubject || subjects[0]?.id || "";
  const [selectedTopicId, setSelectedTopicId] = useState("");
  const [questionCount, setQuestionCount] = useState(30);

  const [session, setSession] = useState<PracticeSession | null>(null);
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

  const [feedback, setFeedback] = useState<{ isCorrect: boolean; scorePercentage: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [inactivityEnded, setInactivityEnded] = useState(false);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const [leftInterfaceTriggered, setLeftInterfaceTriggered] = useState(false);
  const [terminating, setTerminating] = useState(false);

  const questionStartRef = useRef(0);
  const idempotencyKeyRef = useRef("");

  const isPracticeActive = Boolean(session && session.status === "in_progress");

  const handlePracticeInactivity = useCallback(() => {
    setExitDialogOpen(false);
    setInactivityEnded(true);
    setSession((prev) => (prev ? { ...prev, status: "completed" } : null));
  }, []);

  const handleTerminatePractice = useCallback(async () => {
    if (!session || terminating) return;
    setTerminating(true);
    try {
      await apiFetch(`/api/practice/${session.attemptId}/terminate`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: platformQueryKeys.practiceHistory });
      setExitDialogOpen(false);
      setLeftInterfaceTriggered(false);
      setSession(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to terminate practice session.");
    } finally {
      setTerminating(false);
    }
  }, [session, terminating, queryClient]);

  const { secondsRemaining: inactivitySeconds, showInactivityWarning } = useInactivityTimeout({
    enabled: isPracticeActive,
    onTimeout: handlePracticeInactivity,
  });

  useQuizLeaveGuard({
    enabled: isPracticeActive && !exitDialogOpen,
    onLeaveDetected: () => {
      setLeftInterfaceTriggered(true);
      setExitDialogOpen(true);
    },
  });

  useActiveHeartbeat({
    enabled: isPracticeActive,
    subjectId: effectiveSubjectId || null,
    topicId: selectedTopicId || null,
    practiceAttemptId: session?.attemptId ?? null,
  });

  const filteredTopics = topics.filter((t) => t.subject_id === effectiveSubjectId);

  async function handleStartPractice() {
    if (!effectiveSubjectId) return;
    const count = Math.trunc(questionCount);
    if (!Number.isFinite(count) || count < 30 || count > 100) {
      setError("Please select between 30 and 100 questions.");
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const data = await apiFetch<PracticeSession>("/api/practice/start", {
        method: "POST",
        body: JSON.stringify({
          subjectId: effectiveSubjectId,
          topicId: selectedTopicId || null,
          questionCount: count,
        }),
      });
      setSession(data);
      setCurrentIndex(0);
      setFeedback(null);
      setInactivityEnded(false);
      resetAnswerInputs();
      questionStartRef.current = Date.now();
      idempotencyKeyRef.current = crypto.randomUUID();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start practice.");
    } finally {
      setStarting(false);
    }
  }

  async function handleSubmitPractice() {
    if (!session || submitting || feedback) return;
    const currentQ = session.questions[currentIndex];
    if (!currentQ) return;

    const payload = getPayloadForQuestion(currentQ);
    if (!payload) {
      setError("Please enter or select an answer.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const data = await apiFetch<PracticeSubmitResponse>(
        `/api/practice/${session.attemptId}/submit`,
        {
          method: "POST",
          body: JSON.stringify({
            questionId: currentQ.id,
            idempotencyKey: idempotencyKeyRef.current,
            timeSpentSeconds: Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000)),
            answer: payload,
          }),
        }
      );

      setFeedback({ isCorrect: data.isCorrect, scorePercentage: data.scorePercentage });
      setSession((prev) =>
        prev
          ? {
              ...prev,
              status: data.completed ? "completed" : data.attemptStatus,
              answeredCount: data.answeredCount,
              correctCount: data.correctCount,
              incorrectCount: data.incorrectCount,
              scorePercentage: data.scorePercentage,
            }
          : null
      );
      if (data.completed) {
        queryClient.invalidateQueries({ queryKey: platformQueryKeys.practiceHistory });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleNext() {
    if (!session) return;
    if (currentIndex + 1 < session.questions.length) {
      setCurrentIndex((i) => i + 1);
      setFeedback(null);
      resetAnswerInputs();
      setError(null);
      questionStartRef.current = Date.now();
      idempotencyKeyRef.current = crypto.randomUUID();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary" />
            Independent Practice Mode
          </h1>
          <p className="text-sm text-muted-foreground">
            Practice randomized questions freely without affecting structured topic unlocks or
            mastery qualification.
          </p>
        </div>
        <Badge variant="secondary">Isolated from Structured Progression</Badge>
      </div>

      <Alert className="flex items-start gap-2.5">
        <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <span>
          Practice attempts have their own separate question bank, scores, and history. Scoring 100%
          in Practice never unlocks structured topics.
        </span>
      </Alert>

      {!session && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={!isOffline && practiceSource !== "offline" ? "default" : "outline"}
            disabled={isOffline}
            onClick={() => setPracticeSource("online")}
          >
            Online Practice
          </Button>
          <Button
            size="sm"
            variant={isOffline || practiceSource === "offline" ? "default" : "outline"}
            onClick={() => setPracticeSource("offline")}
          >
            {isOffline ? (
              <WifiOff className="h-3.5 w-3.5" />
            ) : (
              <HardDriveDownload className="h-3.5 w-3.5" />
            )}
            Downloaded (Zero Data)
          </Button>
        </div>
      )}

      {!session && (isOffline || practiceSource === "offline") ? (
        <OfflinePracticeRunner />
      ) : !session ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Configure Practice Session</CardTitle>
              <CardDescription>Select a subject and optional topic</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {catalogQuery.isError && (
                <Alert variant="destructive">
                  {catalogQuery.error instanceof Error
                    ? catalogQuery.error.message
                    : "Failed to load practice catalog."}
                </Alert>
              )}
              {error && <Alert variant="destructive">{error}</Alert>}

              {catalogQuery.isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="practice-subject">Subject</Label>
                    <select
                      id="practice-subject"
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                      value={effectiveSubjectId}
                      onChange={(e) => {
                        setSelectedSubjectId(e.target.value);
                        setSelectedTopicId("");
                      }}
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="practice-topic">Topic (Optional)</Label>
                    <select
                      id="practice-topic"
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                      value={selectedTopicId}
                      onChange={(e) => setSelectedTopicId(e.target.value)}
                    >
                      <option value="">All Topics in Subject</option>
                      {filteredTopics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="practice-count">Questions (30 – 100)</Label>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        Min 30 · Max 100
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="practice-count"
                        type="number"
                        min={30}
                        max={100}
                        step={1}
                        className="h-10 w-28 rounded-lg border border-input bg-card px-3 text-sm tabular-nums"
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value))}
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[30, 50, 75, 100].map((preset) => (
                          <Button
                            key={preset}
                            type="button"
                            size="sm"
                            variant={questionCount === preset ? "default" : "outline"}
                            onClick={() => setQuestionCount(preset)}
                            className="tabular-nums"
                          >
                            {preset}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <Button
                    className="w-full"
                    disabled={starting || !effectiveSubjectId}
                    onClick={handleStartPractice}
                  >
                    {starting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    Start Practice
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Practice History</CardTitle>
              <CardDescription>Tracked separately from structured assessments</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {historyQuery.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-12 w-full rounded-lg" />
                  <Skeleton className="h-12 w-full rounded-lg" />
                </div>
              ) : history.length === 0 ? (
                <p className="text-sm text-muted-foreground">No practice sessions yet.</p>
              ) : (
                history.slice(0, 8).map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium text-foreground">{h.subjects?.title ?? "Practice"}</p>
                      <p className="text-xs text-muted-foreground">
                        {h.correct_count}/{h.total_questions} correct ·{" "}
                        {new Date(h.started_at).toLocaleDateString()}
                      </p>
                    </div>
                    <Badge variant="secondary" className="tabular-nums">
                      {formatPercent(h.score_percentage)}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : session.status === "completed" ? (
        <Card className="max-w-xl mx-auto">
          <CardHeader>
            <CardTitle>Practice Session Complete</CardTitle>
            <CardDescription>
              Final Practice Score: {formatPercent(session.scorePercentage)} ({session.correctCount}/
              {session.totalQuestions})
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {inactivityEnded && (
              <Alert variant="warning" className="flex items-start gap-2.5 text-xs">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  This practice session ended automatically after 3 minutes of inactivity.
                </span>
              </Alert>
            )}
            <Button onClick={() => setSession(null)}>
              <RotateCcw className="h-4 w-4" />
              New Practice Session
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="max-w-3xl mx-auto">
          <CardHeader className="space-y-3">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Practice Question {currentIndex + 1} of {session.totalQuestions}
              </span>
              <span className="font-semibold text-foreground tabular-nums">
                Score: {formatPercent(session.scorePercentage)}
              </span>
            </div>
            <Progress value={Math.round((session.answeredCount / session.totalQuestions) * 100)} />
          </CardHeader>
          <CardContent className="space-y-5">
            {showInactivityWarning && (
              <Alert variant="warning" className="flex items-center gap-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  No activity detected. Practice will end automatically in{" "}
                  <strong className="tabular-nums">{inactivitySeconds}s</strong>.
                </span>
              </Alert>
            )}
            {session.questions[currentIndex] && (
              <QuestionRenderer
                question={session.questions[currentIndex]}
                disabled={submitting || Boolean(feedback)}
                selectedOptionId={selectedOptionId}
                onSelectOption={setSelectedOptionId}
                textAnswer={textAnswer}
                onChangeTextAnswer={setTextAnswer}
                numericValue={numericValue}
                onChangeNumericValue={setNumericValue}
                unitValue={unitValue}
                onChangeUnitValue={setUnitValue}
                onEnterSubmit={handleSubmitPractice}
              />
            )}

            {error && <Alert variant="destructive">{error}</Alert>}

            {feedback && (
              <Alert variant={feedback.isCorrect ? "success" : "destructive"}>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-semibold">
                    {feedback.isCorrect ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" /> Correct!
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4" /> Incorrect
                      </>
                    )}
                  </span>
                  <span className="text-xs tabular-nums">
                    Score: {formatPercent(feedback.scorePercentage)}
                  </span>
                </div>
              </Alert>
            )}

            <div className="flex justify-between">
              <Button
                variant="ghost"
                onClick={() => {
                  setLeftInterfaceTriggered(false);
                  setExitDialogOpen(true);
                }}
              >
                <LogOut className="h-4 w-4" />
                Exit Practice
              </Button>
              {!feedback ? (
                <Button onClick={handleSubmitPractice} disabled={submitting}>
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Submit Answer
                </Button>
              ) : (
                <Button onClick={handleNext}>
                  Next Question
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog
        open={exitDialogOpen}
        onOpenChange={(open) => {
          setExitDialogOpen(open);
          if (!open) setLeftInterfaceTriggered(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {leftInterfaceTriggered ? "You Left the Quiz Interface" : "Terminate Practice?"}
            </DialogTitle>
            <DialogDescription>
              Do you want to terminate this practice quiz, or continue in case leaving was a
              mistake? Terminated sessions will not appear in your history.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setExitDialogOpen(false);
                setLeftInterfaceTriggered(false);
              }}
              disabled={terminating}
            >
              Continue Quiz
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleTerminatePractice}
              disabled={terminating}
            >
              {terminating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogOut className="h-4 w-4" />
              )}
              {terminating ? "Terminating..." : "Terminate Quiz"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PracticePage() {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full rounded-2xl" />}>
      <PracticePageContent />
    </Suspense>
  );
}
