"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Clock,
  Loader2,
  Mic,
  Send,
  ShieldAlert,
} from "lucide-react";
import { apiFetch } from "@/lib/http/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { QuestionRenderer, buildAnswerPayload } from "@/components/assessment/QuestionRenderer";
import { AssessmentWatermark } from "@/components/assessment/AssessmentWatermark";
import { PreAssessmentMediaCheck } from "@/components/assessment/PreAssessmentMediaCheck";
import { useActiveHeartbeat } from "@/hooks/useActiveHeartbeat";
import { useProctoringMonitor } from "@/hooks/useProctoringMonitor";
import { useAssessmentSecurity } from "@/hooks/useAssessmentSecurity";
import { formatDuration } from "@/lib/utils/format";
import {
  DEFAULT_ASSESSMENT_SECURITY_CONFIG,
  type AssessmentSecurityConfig,
} from "@/modules/assessment-security/types";
import type {
  QuizBatchSessionDTO,
  StudentQuizBatchCardDTO,
} from "@/modules/quiz-batches/student-service";
import type { FinalizeQuizBatchResult } from "@/modules/quiz-batches/grading-service";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";
import { cn } from "@/lib/utils/cn";

export function QuizBatchRunner({ batchId }: { batchId: string }) {
  const router = useRouter();
  const [metaLoading, setMetaLoading] = useState(true);
  const [batchCard, setBatchCard] = useState<StudentQuizBatchCardDTO | null>(null);
  const [session, setSession] = useState<QuizBatchSessionDTO | null>(null);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answersByQ, setAnswersByQ] = useState<Record<string, SubmittedAnswerPayload>>({});
  const [savingQ, setSavingQ] = useState<string | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [finalResult, setFinalResult] = useState<FinalizeQuizBatchResult | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  // Per-question controlled inputs
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [numericValue, setNumericValue] = useState("");
  const [unitValue, setUnitValue] = useState("");

  const autoExpireTriggeredRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function loadMeta() {
      try {
        const res = await apiFetch<{ batches: StudentQuizBatchCardDTO[] }>(
          "/api/student/quiz-batches"
        );
        if (!active) return;
        const found = res.batches.find((b) => b.batchId === batchId) ?? null;
        if (!found) {
          setError("This quiz batch is unavailable for your registered subject combination.");
        } else {
          setBatchCard(found);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load quiz details.");
        }
      } finally {
        if (active) setMetaLoading(false);
      }
    }
    loadMeta();
    return () => {
      active = false;
    };
  }, [batchId]);

  function hydrateInputsForQuestion(
    question: SanitizedQuestionDTO | null,
    answersMap: Record<string, SubmittedAnswerPayload>
  ) {
    if (!question) return;
    const saved = answersMap[question.id];
    setSelectedOptionId(saved?.questionType === "mcq" ? (saved.selectedOptionId ?? "") : "");
    setSelectedOptionIds(
      saved?.questionType === "multiple_select" ? (saved.selectedOptionIds ?? []) : []
    );
    setTextAnswer(
      saved?.questionType === "short_answer"
        ? (saved.textAnswer ?? "")
        : saved?.questionType === "essay"
          ? (saved.essayText ?? "")
          : ""
    );
    setNumericValue(saved?.questionType === "numerical" ? (saved.numericValue ?? "") : "");
    setUnitValue(saved?.questionType === "numerical" ? (saved.unit ?? "") : "");
  }

  const startSession = useCallback(
    async (checks?: {
      monitoringConsent: boolean;
      cameraVerified: boolean;
      micVerified: boolean;
    }) => {
      setStarting(true);
      setError(null);
      try {
        const data = await apiFetch<QuizBatchSessionDTO>(
          `/api/student/quiz-batches/${batchId}/start`,
          {
            method: "POST",
            body: JSON.stringify(checks ?? {}),
          }
        );
        setSession(data);
        const restored: Record<string, SubmittedAnswerPayload> = {};
        for (const r of data.responses) {
          if (r.submittedAnswer) {
            restored[r.questionId] = r.submittedAnswer;
          }
        }
        setAnswersByQ(restored);
        hydrateInputsForQuestion(data.questions[0] ?? null, restored);
        const deadlineMs = Date.parse(data.deadlineAt);
        const serverNowMs = Date.parse(data.serverNow);
        if (Number.isFinite(deadlineMs) && Number.isFinite(serverNowMs)) {
          setRemainingSeconds(Math.max(0, Math.round((deadlineMs - serverNowMs) / 1000)));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to start quiz batch.");
      } finally {
        setStarting(false);
      }
    },
    [batchId]
  );

  // Auto-start unmonitored quizzes once metadata loads
  useEffect(() => {
    if (
      !metaLoading &&
      batchCard &&
      batchCard.monitoringMode === "DISABLED" &&
      !session &&
      !starting &&
      !error
    ) {
      const timer = setTimeout(() => {
        void startSession();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [metaLoading, batchCard, session, starting, error, startSession]);

  const currentQuestion = session?.questions[currentIndex] ?? null;

  const handleFinalize = useCallback(
    async (mode: "submit" | "expire" | "terminate", reason?: string) => {
      if (!session || finalizing || finalResult) return;
      setFinalizing(true);
      try {
        const res = await apiFetch<FinalizeQuizBatchResult>(
          `/api/student/quiz-batches/${batchId}/finalize`,
          {
            method: "POST",
            body: JSON.stringify({ attemptId: session.attemptId, mode, reason }),
          }
        );
        setFinalResult(res);
        if (mediaStream) {
          for (const t of mediaStream.getTracks()) t.stop();
          setMediaStream(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to finalize assessment.");
      } finally {
        setFinalizing(false);
      }
    },
    [session, finalizing, finalResult, batchId, mediaStream]
  );

  // Server-authoritative countdown tick
  useEffect(() => {
    if (!session || finalResult || remainingSeconds === null) return;
    const id = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          if (!autoExpireTriggeredRef.current) {
            autoExpireTriggeredRef.current = true;
            handleFinalize("expire", "Time limit expired");
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [session, finalResult, remainingSeconds, handleFinalize]);

  const securityConfig: AssessmentSecurityConfig = useMemo(() => {
    if (!session) return DEFAULT_ASSESSMENT_SECURITY_CONFIG;
    const ip = session.batch.integrityPolicy;
    return {
      ...DEFAULT_ASSESSMENT_SECURITY_CONFIG,
      requireFullscreen: ip.requireFullscreen,
      strictExitTermination: ip.terminateOnExit,
      terminateOnFullscreenExit: ip.terminateOnFullscreenExit,
      cameraMonitoringEnabled: session.batch.monitoringMode !== "DISABLED",
      audioMonitoringEnabled: session.batch.monitoringMode === "CAMERA_AND_MICROPHONE_REQUIRED",
      requireCameraPermission: session.batch.monitoringMode !== "DISABLED",
      requireMicrophonePermission:
        session.batch.monitoringMode === "CAMERA_AND_MICROPHONE_REQUIRED",
    };
  }, [session]);

  useActiveHeartbeat({
    enabled: Boolean(session && !finalResult),
    attemptId: session?.attemptId ?? null,
    sessionId: session?.sessionId ?? null,
  });

  useEffect(() => {
    return () => {
      if (mediaStream) {
        for (const t of mediaStream.getTracks()) t.stop();
      }
    };
  }, [mediaStream]);

  useProctoringMonitor({
    enabled: Boolean(session && !finalResult && session.batch.monitoringMode !== "DISABLED"),
    attemptId: session?.attemptId ?? null,
    assessmentId: batchId,
    sessionId: session?.sessionId ?? null,
    stream: mediaStream,
    securityConfig,
  });

  useAssessmentSecurity({
    enabled: Boolean(session && !finalResult),
    attemptId: session?.attemptId ?? null,
    sessionId: session?.sessionId ?? null,
    assessmentId: batchId,
    securityConfig,
    onTerminated: (reason: string) => handleFinalize("terminate", reason),
    onPendingExitIntent: () => {},
  });

  async function saveCurrentAnswer(): Promise<boolean> {
    if (!session || !currentQuestion) return true;
    const payload = buildAnswerPayload(currentQuestion, {
      selectedOptionId,
      selectedOptionIds,
      textAnswer,
      numericValue,
      unitValue,
    });
    if (!payload) return true;

    setSavingQ(currentQuestion.id);
    setError(null);
    try {
      await apiFetch(`/api/assessments/${session.attemptId}/submit`, {
        method: "POST",
        body: JSON.stringify({
          questionId: currentQuestion.id,
          sessionId: session.sessionId,
          timeSpentSeconds: 0,
          answer: payload,
        }),
      });
      setAnswersByQ((prev) => ({ ...prev, [currentQuestion.id]: payload }));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save answer.");
      return false;
    } finally {
      setSavingQ(null);
    }
  }

  async function goToQuestion(idx: number) {
    await saveCurrentAnswer();
    setCurrentIndex(idx);
    const nextQ = session?.questions[idx] ?? null;
    hydrateInputsForQuestion(nextQ, answersByQ);
  }

  if (metaLoading || (starting && !session)) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Skeleton className="h-12 w-1/2 rounded-xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <Alert variant="destructive">{error}</Alert>
        <Button variant="outline" onClick={() => router.push("/quizzes")}>
          Back to Quizzes &amp; Challenges
        </Button>
      </div>
    );
  }

  if (batchCard && batchCard.monitoringMode !== "DISABLED" && !session) {
    return (
      <PreAssessmentMediaCheck
        title={batchCard.title}
        instructions={batchCard.description}
        monitoringMode={batchCard.monitoringMode}
        retentionDays={90}
        onReady={(checks) => {
          setMediaStream(checks.stream);
          startSession({
            monitoringConsent: checks.monitoringConsent,
            cameraVerified: checks.cameraVerified,
            micVerified: checks.micVerified,
          });
        }}
        onCancel={() => router.push("/quizzes")}
      />
    );
  }

  if (finalResult) {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-2">
              {finalResult.reviewRequired ? (
                <ShieldAlert className="h-5 w-5 text-amber-600" />
              ) : (
                <Check className="h-5 w-5 text-emerald-600" />
              )}
              {finalResult.reviewRequired
                ? "Submitted — Awaiting Integrity Review"
                : "Assessment Completed"}
            </CardTitle>
            <CardDescription>{session?.batch.title}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert variant={finalResult.reviewRequired ? "warning" : "success"}>
              {finalResult.studentMessage}
            </Alert>

            {!finalResult.reviewRequired && (
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-secondary/40 p-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Score</p>
                  <p className="text-2xl font-bold tabular-nums">{finalResult.scorePercentage}%</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Marks</p>
                  <p className="text-2xl font-bold tabular-nums">
                    {finalResult.earnedMarks} / {finalResult.totalMarks}
                  </p>
                </div>
              </div>
            )}

            <Button className="w-full" asChild>
              <Link href="/quizzes">Return to Quizzes &amp; Challenges</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!session || !currentQuestion) return null;

  const answeredCount = Object.keys(answersByQ).length;
  const progressPct = Math.round((answeredCount / Math.max(1, session.totalQuestions)) * 100);

  return (
    <div className="relative mx-auto max-w-4xl space-y-5">
      {session.batch.monitoringMode !== "DISABLED" && (
        <AssessmentWatermark
          studentName={session.studentDisplayName}
          assessmentId={session.batch.title}
          sessionId={session.attemptId}
        />
      )}

      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-foreground">{session.batch.title}</h1>
          <p className="text-xs text-muted-foreground">
            {session.batch.combinationLabel} · Question {currentIndex + 1} of{" "}
            {session.totalQuestions}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {session.batch.monitoringMode !== "DISABLED" && (
            <Badge variant="warning" className="gap-1">
              <Camera className="h-3 w-3" />
              {session.batch.monitoringMode === "CAMERA_AND_MICROPHONE_REQUIRED" && (
                <Mic className="h-3 w-3" />
              )}
              Monitored
            </Badge>
          )}
          {remainingSeconds !== null && (
            <Badge
              variant={remainingSeconds < 120 ? "destructive" : "secondary"}
              className="gap-1.5 font-mono text-sm px-3 py-1"
            >
              <Clock className="h-3.5 w-3.5" />
              {formatDuration(remainingSeconds)}
            </Badge>
          )}
        </div>
      </div>

      <Progress value={progressPct} />

      {error && <Alert variant="destructive">{error}</Alert>}

      {/* Question Card */}
      <Card>
        <CardContent className="pt-6 space-y-6">
          <QuestionRenderer
            question={currentQuestion}
            protectedMode
            selectedOptionId={selectedOptionId}
            onSelectOption={setSelectedOptionId}
            selectedOptionIds={selectedOptionIds}
            onToggleOption={(id) =>
              setSelectedOptionIds((prev) =>
                prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
              )
            }
            textAnswer={textAnswer}
            onChangeTextAnswer={setTextAnswer}
            numericValue={numericValue}
            onChangeNumericValue={setNumericValue}
            unitValue={unitValue}
            onChangeUnitValue={setUnitValue}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border">
            <Button
              type="button"
              variant="outline"
              disabled={currentIndex === 0 || Boolean(savingQ)}
              onClick={() => goToQuestion(currentIndex - 1)}
            >
              <ArrowLeft className="h-4 w-4" />
              Previous
            </Button>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={Boolean(savingQ)}
                onClick={() => saveCurrentAnswer()}
              >
                {savingQ === currentQuestion.id && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Answer
              </Button>

              {currentIndex < session.questions.length - 1 ? (
                <Button
                  type="button"
                  disabled={Boolean(savingQ)}
                  onClick={() => goToQuestion(currentIndex + 1)}
                >
                  Save &amp; Next
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={finalizing}
                  onClick={async () => {
                    await saveCurrentAnswer();
                    await handleFinalize("submit");
                  }}
                >
                  {finalizing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Submit Assessment
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Question Navigator */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">
            Question Navigator ({answeredCount}/{session.totalQuestions} answered)
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {session.questions.map((q, idx) => {
            const answered = Boolean(answersByQ[q.id]);
            const active = idx === currentIndex;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => goToQuestion(idx)}
                className={cn(
                  "h-9 w-9 rounded-lg border text-xs font-semibold transition-colors cursor-pointer",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : answered
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-border bg-card text-muted-foreground hover:bg-secondary"
                )}
              >
                {idx + 1}
              </button>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
