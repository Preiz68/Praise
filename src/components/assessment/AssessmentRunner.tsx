"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  RotateCcw,
  Award,
  Loader2,
  Unlock,
  Target,
  CornerDownLeft,
  SkipForward,
  Check,
  Flag,
  LogOut,
  AlertTriangle,
  ShieldAlert,
  Maximize2,
  WifiOff,
  Camera,
  Mic,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AnimatedQuestionTransition,
  FadeSlideIn,
} from "@/components/motion/MotionPrimitives";
import { QuestionRenderer } from "@/components/assessment/QuestionRenderer";
import { AssessmentWatermark } from "@/components/assessment/AssessmentWatermark";
import { useActiveHeartbeat } from "@/hooks/useActiveHeartbeat";
import { useInactivityTimeout } from "@/hooks/useInactivityTimeout";
import {
  isFullscreenSupported,
  tryEnterFullscreen,
  tryExitFullscreen,
  useAssessmentSecurity,
  type PendingExitIntent,
} from "@/hooks/useAssessmentSecurity";
import { useQuestionAnswerState } from "@/hooks/useQuestionAnswerState";
import { useProctoringMonitor } from "@/hooks/useProctoringMonitor";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useAppUser } from "@/components/providers/UserContext";
import {
  enqueueSyncOperation,
  getUserQuestionsForSet,
  getUserQuestionSets,
  getUserSubjects,
  getUserTopics,
} from "@/lib/offline/db";
import { gradeSingleQuestionLocally } from "@/lib/offline/local-grader";
import { requestSwBackgroundSync } from "@/lib/pwa/sw-bridge";
import { shuffleArray, shuffleMcqOptions } from "@/lib/utils/shuffle";
import type { OfflineQuestionRecord } from "@/types/offline";
import { apiFetch } from "@/lib/http/client";
import { cn } from "@/lib/utils/cn";
import { formatDuration, formatPercent } from "@/lib/utils/format";
import {
  DEFAULT_ASSESSMENT_SECURITY_CONFIG,
  type AssessmentSecurityConfig,
} from "@/modules/assessment-security/types";
import type {
  AnswerVerificationResult,
  SanitizedQuestionDTO,
  SubmittedAnswerPayload,
} from "@/types/domain";

interface InitialSession {
  attemptId: string;
  sessionId?: string;
  studentDisplayName?: string;
  securityConfig?: AssessmentSecurityConfig;
  resumed: boolean;
  status: string;
  lifecycleState?: string;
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
  responses: {
    questionId: string;
    isCorrect: boolean;
    answeredAt: string;
    changeCount?: number;
    submittedAnswer?: SubmittedAnswerPayload | null;
  }[];
}

const MAX_ANSWER_CHANGES = 2;

interface TopicEntryInfo {
  id: string;
  title: string;
  subjectId: string;
  subjectTitle: string;
  masteryThreshold: number;
  availableQuestionsCount: number;
  securityConfig?: AssessmentSecurityConfig;
  retakeBlocked?: boolean;
}

const SESSION_KEY_PREFIX = "praevail_assess_session_";

export function AssessmentRunner({ topicId }: { topicId: string }) {
  const router = useRouter();
  const user = useAppUser();
  const userId = user?.userId ?? "";
  const { isOffline: isDeviceOffline } = useOnlineStatus();
  const [session, setSession] = useState<InitialSession | null>(null);
  const [topicInfo, setTopicInfo] = useState<TopicEntryInfo | null>(null);
  const [selectedQuestionCount, setSelectedQuestionCount] = useState(30);
  const [securityAcknowledged, setSecurityAcknowledged] = useState(false);
  const [startingQuiz, setStartingQuiz] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [terminatedReason, setTerminatedReason] = useState<string | null>(null);
  const [pendingExitIntent, setPendingExitIntent] = useState<PendingExitIntent | null>(null);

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
  const [answeredQuestionIds, setAnsweredQuestionIds] = useState<Set<string>>(() => new Set());
  const [answerMetaByQuestionId, setAnswerMetaByQuestionId] = useState<
    Record<string, { changeCount: number; submittedAnswer: SubmittedAnswerPayload | null }>
  >({});
  const [skippedQuestionIds, setSkippedQuestionIds] = useState<Set<string>>(() => new Set());
  const [finishingEarly, setFinishingEarly] = useState(false);
  const [inactivityEnded, setInactivityEnded] = useState(false);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const [exitingQuiz, setExitingQuiz] = useState(false);
  const [proctoringStream, setProctoringStream] = useState<MediaStream | null>(null);
  const [cameraPermStatus, setCameraPermStatus] = useState<"idle" | "granted" | "denied" | "unavailable">("idle");
  const [micPermStatus, setMicPermStatus] = useState<"idle" | "granted" | "denied" | "unavailable">("idle");
  const [testingDevices, setTestingDevices] = useState(false);
  const clockOffsetRef = useRef<number>(0);
  const expireTriggeredRef = useRef<boolean>(false);
  const questionStartRef = useRef<number>(0);
  const idempotencyKeyRef = useRef<string>("");
  const offlineQuestionsRef = useRef<Map<string, OfflineQuestionRecord>>(new Map());
  const offlineCorrectIdsRef = useRef<Set<string>>(new Set());
  const offlineStartedAtRef = useRef<string>("");

  const applyLoadedSession = useCallback(
    (data: InitialSession) => {
      setSession(data);
      setElapsedSeconds(data.activeDurationSeconds ?? 0);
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

      const answeredSet = new Set((data.responses ?? []).map((r) => r.questionId));
      const metaMap: Record<
        string,
        { changeCount: number; submittedAnswer: SubmittedAnswerPayload | null }
      > = {};
      for (const r of data.responses ?? []) {
        metaMap[r.questionId] = {
          changeCount: Number(r.changeCount ?? 0),
          submittedAnswer: r.submittedAnswer ?? null,
        };
      }
      setAnsweredQuestionIds(answeredSet);
      setAnswerMetaByQuestionId(metaMap);
      setSkippedQuestionIds(new Set());

      const firstUnanswered = (data.questions ?? []).findIndex((q) => !answeredSet.has(q.id));
      const targetIdx = firstUnanswered >= 0 ? firstUnanswered : 0;
      setCurrentIndex(targetIdx);
      resetAnswerInputs();
      const targetQ = (data.questions ?? [])[targetIdx];
      const existingAns = targetQ ? metaMap[targetQ.id]?.submittedAnswer : null;
      if (existingAns) {
        if (existingAns.questionType === "mcq" && existingAns.selectedOptionId) {
          setSelectedOptionId(existingAns.selectedOptionId);
        } else if (existingAns.questionType === "short_answer" && existingAns.textAnswer) {
          setTextAnswer(existingAns.textAnswer);
        } else if (existingAns.questionType === "essay" && existingAns.essayText) {
          setTextAnswer(existingAns.essayText);
        } else if (existingAns.questionType === "numerical" && existingAns.numericValue) {
          setNumericValue(existingAns.numericValue);
          if (existingAns.unit) setUnitValue(existingAns.unit);
        }
      }
      setSubmitError(null);
      setLastFeedback(null);
      setInactivityEnded(false);
      setExitDialogOpen(false);
      setPendingExitIntent(null);
      setTerminatedReason(null);
      if (data.sessionId && typeof window !== "undefined") {
        window.sessionStorage.setItem(`${SESSION_KEY_PREFIX}${topicId}`, data.sessionId);
      }
      questionStartRef.current = Date.now();
      idempotencyKeyRef.current = crypto.randomUUID();
    },
    [resetAnswerInputs, setNumericValue, setSelectedOptionId, setTextAnswer, setUnitValue, topicId]
  );

  const startSession = useCallback(
    async (count?: number) => {
      const maxAvailable = topicInfo?.availableQuestionsCount ?? 100;
      const minAllowed = isDeviceOffline ? Math.max(1, Math.min(30, maxAvailable)) : 30;
      const targetCount = Math.trunc(count ?? selectedQuestionCount);
      if (!Number.isFinite(targetCount) || targetCount < minAllowed || targetCount > 100) {
        setLoadError(`Please select between ${minAllowed} and 100 questions.`);
        return;
      }

      if (isDeviceOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        const allOffline = Array.from(offlineQuestionsRef.current.values());
        if (allOffline.length === 0 || !topicInfo) {
          setLoadError("No downloaded questions available for this topic offline.");
          return;
        }
        setStartingQuiz(true);
        setLoadError(null);
        setLastFeedback(null);
        offlineCorrectIdsRef.current = new Set();
        const attemptId = `offline_${crypto.randomUUID()}`;
        const chosen = shuffleArray(allOffline).slice(0, Math.min(targetCount, allOffline.length));
        const dtos: SanitizedQuestionDTO[] = chosen.map((q, idx) => ({
          id: q.id,
          question_type: q.questionType,
          prompt_markdown: q.promptMarkdown,
          difficulty: q.difficulty,
          display_order: idx + 1,
          marks: q.marks,
          options:
            q.questionType === "mcq" || q.questionType === "multiple_select"
              ? shuffleMcqOptions(q.options, `${attemptId}:${q.id}`)
              : q.options,
          images: q.images,
          requires_unit: q.requiresUnit,
          max_length: q.maxLength,
          allocated_seconds: q.allocatedSeconds,
          essay_constraints: q.essayConstraints,
        }));
        const totalAllocatedSeconds = dtos.reduce(
          (sum, q) => sum + (q.allocated_seconds ?? 60),
          0
        );
        const now = new Date();
        offlineStartedAtRef.current = now.toISOString();
        applyLoadedSession({
          attemptId,
          resumed: false,
          status: "in_progress",
          attemptNumber: 1,
          totalAllocatedSeconds,
          deadlineAt: new Date(now.getTime() + totalAllocatedSeconds * 1000).toISOString(),
          serverNow: now.toISOString(),
          totalQuestions: dtos.length,
          answeredCount: 0,
          correctCount: 0,
          incorrectCount: 0,
          scorePercentage: 0,
          activeDurationSeconds: 0,
          topic: {
            id: topicInfo.id,
            title: topicInfo.title,
            subjectId: topicInfo.subjectId,
            masteryThreshold: topicInfo.masteryThreshold,
            subjectTitle: topicInfo.subjectTitle,
          },
          questions: dtos,
          responses: [],
        });
        setStartingQuiz(false);
        return;
      }
      const cfg = topicInfo?.securityConfig ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG;
      if (cfg.requireFullscreen && isFullscreenSupported()) {
        await tryEnterFullscreen();
      }
      setStartingQuiz(true);
      setLoadError(null);
      setLastFeedback(null);
      try {
        const storedSessionId =
          typeof window !== "undefined"
            ? (window.sessionStorage.getItem(`${SESSION_KEY_PREFIX}${topicId}`) ?? undefined)
            : undefined;
        const data = await apiFetch<InitialSession>("/api/assessments/start", {
          method: "POST",
          body: JSON.stringify({
            topicId,
            questionCount: targetCount,
            ...(storedSessionId ? { sessionId: storedSessionId } : {}),
          }),
        });
        applyLoadedSession(data);
        void apiFetch(`/api/assessments/${data.attemptId}/monitoring-session`, {
          method: "POST",
          body: JSON.stringify({
            assessmentId: topicId,
            ...(data.sessionId ? { sessionId: data.sessionId } : {}),
            consentAcknowledged: securityAcknowledged,
            cameraStatus: !cfg.cameraMonitoringEnabled
              ? "disabled"
              : cameraPermStatus === "granted"
                ? "granted"
                : cameraPermStatus === "denied"
                  ? "denied"
                  : "unavailable",
            microphoneStatus: !cfg.audioMonitoringEnabled
              ? "disabled"
              : micPermStatus === "granted"
                ? "granted"
                : micPermStatus === "denied"
                  ? "denied"
                  : "unavailable",
          }),
        }).catch(() => {});
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Unable to start assessment.");
      } finally {
        setStartingQuiz(false);
      }
    },
    [
      topicId,
      selectedQuestionCount,
      topicInfo?.securityConfig,
      applyLoadedSession,
      securityAcknowledged,
      cameraPermStatus,
      micPermStatus,
    ]
  );

  useEffect(() => {
    let active = true;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      if (!userId) {
        Promise.resolve().then(() => {
          if (active) {
            setLoadError("Sign in while online first to access downloaded questions offline.");
            setLoading(false);
          }
        });
        return () => {
          active = false;
        };
      }

      Promise.all([
        getUserTopics(userId),
        getUserSubjects(userId),
        getUserQuestionSets(userId),
      ])
        .then(async ([topics, subjects, sets]) => {
          if (!active) return;
          const foundTopic = topics.find((t) => t.id === topicId);
          if (!foundTopic) {
            setLoadError(
              "This topic has not been downloaded yet. Connect to the internet and synchronize to access it offline."
            );
            return;
          }
          const foundSubject = subjects.find((s) => s.id === foundTopic.subjectId);
          const matchingSet =
            sets.find(
              (s) =>
                s.topicId === topicId &&
                s.kind === "curriculum" &&
                !s.isWithdrawn &&
                s.offlinePolicy !== "disabled"
            ) ??
            sets.find(
              (s) => s.topicId === topicId && !s.isWithdrawn && s.offlinePolicy !== "disabled"
            );

          if (!matchingSet) {
            setLoadError(
              "This topic's questions have not been downloaded yet, or offline access was disabled for an admin-organized quiz."
            );
            return;
          }

          const qs = await getUserQuestionsForSet(userId, matchingSet.kind, matchingSet.id);
          if (!active) return;
          if (qs.length === 0) {
            setLoadError(
              "No downloaded questions found for this topic. Connect to the internet and synchronize."
            );
            return;
          }

          offlineQuestionsRef.current = new Map(qs.map((q) => [q.id, q]));
          if (qs.length < 30) {
            setSelectedQuestionCount(qs.length);
          }
          setTopicInfo({
            id: foundTopic.id,
            title: foundTopic.title,
            subjectId: foundSubject?.id ?? matchingSet.subjectId,
            subjectTitle: foundSubject?.title ?? "Subject",
            masteryThreshold: foundTopic.masteryThreshold,
            availableQuestionsCount: qs.length,
            securityConfig: {
              ...DEFAULT_ASSESSMENT_SECURITY_CONFIG,
              cameraMonitoringEnabled: false,
              audioMonitoringEnabled: false,
              requireCameraPermission: false,
              requireMicrophonePermission: false,
            },
          });
        })
        .catch(() => {
          if (active) setLoadError("Unable to load downloaded topic questions.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });

      return () => {
        active = false;
      };
    }

    const storedSessionId =
      typeof window !== "undefined"
        ? (window.sessionStorage.getItem(`${SESSION_KEY_PREFIX}${topicId}`) ?? undefined)
        : undefined;
    const qs = new URLSearchParams({ topicId });
    if (storedSessionId) qs.set("sessionId", storedSessionId);

    apiFetch<{ activeSession: InitialSession | null; topicInfo: TopicEntryInfo | null }>(
      `/api/assessments/start?${qs.toString()}`
    )
      .then((data) => {
        if (!active) return;
        if (data.activeSession) {
          applyLoadedSession(data.activeSession);
        } else if (data.topicInfo) {
          setTopicInfo(data.topicInfo);
        }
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
  const isTerminated = Boolean(
    terminatedReason ||
      session?.status === "terminated" ||
      session?.status === "abandoned" ||
      session?.lifecycleState === "TERMINATED" ||
      session?.lifecycleState === "ABANDONED"
  );
  const isActiveQuiz = Boolean(session && !isCompleted && !isTerminated);
  const activeSecurityConfig =
    session?.securityConfig ?? topicInfo?.securityConfig ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG;

  const handleServerOrClientTerminated = useCallback(
    (reason: string | null) => {
      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${topicId}`);
      }
      setExitDialogOpen(false);
      setPendingExitIntent(null);
      setTerminatedReason(reason || "APP_OR_TAB_EXIT");
      setSession((prev) =>
        prev ? { ...prev, status: "terminated", lifecycleState: "TERMINATED" } : null
      );
      void tryExitFullscreen();
    },
    [topicId]
  );

  useActiveHeartbeat({
    enabled: isActiveQuiz && !session?.attemptId.startsWith("offline_"),
    subjectId: session?.topic?.subjectId ?? null,
    topicId,
    attemptId: session?.attemptId ?? null,
    sessionId: session?.sessionId ?? null,
    onServerTerminated: handleServerOrClientTerminated,
  });

  useEffect(() => {
    if (!session || isCompleted) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setElapsedSeconds((prev) => prev + 1);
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
    questionStartRef.current = Date.now();
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [resetAnswerInputs]);

  const hydrateInputsFromAnswer = useCallback(
    (ans: SubmittedAnswerPayload | null | undefined) => {
      if (!ans) return;
      if (ans.questionType === "mcq" && ans.selectedOptionId) {
        setSelectedOptionId(ans.selectedOptionId);
      } else if (ans.questionType === "short_answer" && ans.textAnswer) {
        setTextAnswer(ans.textAnswer);
      } else if (ans.questionType === "essay" && ans.essayText) {
        setTextAnswer(ans.essayText);
      } else if (ans.questionType === "numerical" && ans.numericValue) {
        setNumericValue(ans.numericValue);
        if (ans.unit) setUnitValue(ans.unit);
      }
    },
    [setNumericValue, setSelectedOptionId, setTextAnswer, setUnitValue]
  );

  const goToQuestion = useCallback(
    (nextIndex: number) => {
      if (!session || nextIndex < 0 || nextIndex >= session.questions.length) return;
      setCurrentIndex(nextIndex);
      resetInputs();
      const targetQ = session.questions[nextIndex];
      if (targetQ) {
        hydrateInputsFromAnswer(answerMetaByQuestionId[targetQ.id]?.submittedAnswer);
      }
    },
    [session, resetInputs, hydrateInputsFromAnswer, answerMetaByQuestionId]
  );

  const findNextUnansweredIndex = useCallback(
    (fromIndex: number, answeredSet: ReadonlySet<string>) => {
      if (!session) return -1;
      for (let i = fromIndex + 1; i < session.questions.length; i++) {
        if (!answeredSet.has(session.questions[i]!.id)) return i;
      }
      for (let i = 0; i < fromIndex; i++) {
        if (!answeredSet.has(session.questions[i]!.id)) return i;
      }
      return -1;
    },
    [session]
  );

  const handleVerifySubmit = useCallback(async () => {
    if (!session || !currentQuestion || submitting) {
      return;
    }

    const wasAlreadyAnswered = answeredQuestionIds.has(currentQuestion.id);
    const existingMeta = answerMetaByQuestionId[currentQuestion.id];
    const currentChangeCount = existingMeta?.changeCount ?? 0;
    if (wasAlreadyAnswered && currentChangeCount >= MAX_ANSWER_CHANGES) {
      return;
    }

    const payload = getPayloadForQuestion(currentQuestion);
    if (!payload) {
      setSubmitError("Please provide an answer before submitting, or click Skip.");
      return;
    }

    if (wasAlreadyAnswered) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    setSubmitting(true);
    setSubmitError(null);
    const timeSpentSeconds = Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000));

    try {
      let result: AnswerVerificationResult;
      if (session.attemptId.startsWith("offline_")) {
        const offlineQ = offlineQuestionsRef.current.get(currentQuestion.id);
        const isCorrect = offlineQ ? await gradeSingleQuestionLocally(offlineQ, payload) : false;
        if (isCorrect) {
          offlineCorrectIdsRef.current.add(currentQuestion.id);
        } else {
          offlineCorrectIdsRef.current.delete(currentQuestion.id);
        }

        const nextAnsweredCount = wasAlreadyAnswered
          ? answeredQuestionIds.size
          : answeredQuestionIds.size + 1;
        const totalQuestions = session.questions.length;
        const correctCount = offlineCorrectIdsRef.current.size;
        const incorrectCount = Math.max(0, nextAnsweredCount - correctCount);
        const scorePercentage =
          totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 10000) / 100 : 0;
        const completed = nextAnsweredCount >= totalQuestions;
        const nextChangeCount = wasAlreadyAnswered ? currentChangeCount + 1 : currentChangeCount;

        if (completed && userId && session.topic) {
          const allAnswers = session.questions
            .map((q) => {
              const ans =
                q.id === currentQuestion.id
                  ? payload
                  : answerMetaByQuestionId[q.id]?.submittedAnswer;
              const oq = offlineQuestionsRef.current.get(q.id);
              return ans && oq ? { questionId: q.id, kind: oq.kind, answer: ans } : null;
            })
            .filter(Boolean);
          if (allAnswers.length > 0) {
            await enqueueSyncOperation({
              operationId: crypto.randomUUID(),
              userId,
              type: "practice_completion",
              payload: {
                sessionId: session.attemptId,
                subjectId: session.topic.subjectId,
                topicId: session.topic.id,
                startedAt: offlineStartedAtRef.current || new Date().toISOString(),
                completedAt: new Date().toISOString(),
                answers: allAnswers,
              },
              createdAt: new Date().toISOString(),
              attempts: 0,
              lastAttemptAt: null,
              nextRetryAt: null,
              status: "pending",
              lastError: null,
            });
            void requestSwBackgroundSync();
          }
        }

        result = {
          alreadyRecorded: false,
          isCorrect,
          attemptStatus: completed ? "completed" : "in_progress",
          answeredCount: nextAnsweredCount,
          totalQuestions,
          correctCount,
          incorrectCount,
          scorePercentage,
          isQualified: scorePercentage >= (session.topic?.masteryThreshold ?? 90),
          completed,
          unlockedNextTopicId: null,
          activeDurationSeconds: elapsedSeconds,
          changeCount: nextChangeCount,
          remainingChanges: Math.max(0, MAX_ANSWER_CHANGES - nextChangeCount),
        };
      } else {
        result = await apiFetch<AnswerVerificationResult>(
          `/api/assessments/${session.attemptId}/submit`,
          {
            method: "POST",
            body: JSON.stringify({
              questionId: currentQuestion.id,
              idempotencyKey: idempotencyKeyRef.current,
              ...(session.sessionId ? { sessionId: session.sessionId } : {}),
              timeSpentSeconds,
              answer: payload,
            }),
          }
        );
      }

      const nextChangeCount =
        result.changeCount ?? (wasAlreadyAnswered && !result.alreadyRecorded ? currentChangeCount + 1 : currentChangeCount);

      const nextAnswered = new Set(answeredQuestionIds);
      nextAnswered.add(currentQuestion.id);
      setAnsweredQuestionIds(nextAnswered);
      setAnswerMetaByQuestionId((prev) => ({
        ...prev,
        [currentQuestion.id]: {
          changeCount: nextChangeCount,
          submittedAnswer: payload,
        },
      }));
      setSkippedQuestionIds((prev) => {
        const next = new Set(prev);
        next.delete(currentQuestion.id);
        return next;
      });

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

      if (result.completed) {
        setLastFeedback(result);
      } else if (!wasAlreadyAnswered) {
        const nextIdx = findNextUnansweredIndex(currentIndex, nextAnswered);
        if (nextIdx >= 0) {
          goToQuestion(nextIdx);
        } else {
          resetInputs();
          hydrateInputsFromAnswer(payload);
        }
      } else {
        idempotencyKeyRef.current = crypto.randomUUID();
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Network error while saving answer. Your progress is safe; please retry."
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    session,
    currentQuestion,
    submitting,
    answeredQuestionIds,
    answerMetaByQuestionId,
    getPayloadForQuestion,
    findNextUnansweredIndex,
    currentIndex,
    goToQuestion,
    resetInputs,
    hydrateInputsFromAnswer,
  ]);

  const handleSkipQuestion = useCallback(() => {
    if (!session || !currentQuestion || submitting) return;
    if (!answeredQuestionIds.has(currentQuestion.id)) {
      setSkippedQuestionIds((prev) => {
        const next = new Set(prev);
        next.add(currentQuestion.id);
        return next;
      });
    }
    const nextUnanswered = findNextUnansweredIndex(currentIndex, answeredQuestionIds);
    if (nextUnanswered >= 0 && nextUnanswered !== currentIndex) {
      goToQuestion(nextUnanswered);
    } else if (currentIndex + 1 < session.questions.length) {
      goToQuestion(currentIndex + 1);
    } else {
      goToQuestion(0);
    }
  }, [
    session,
    currentQuestion,
    submitting,
    answeredQuestionIds,
    findNextUnansweredIndex,
    currentIndex,
    goToQuestion,
  ]);

  const finalizeAttempt = useCallback(async () => {
    if (!session) return null;
    if (session.attemptId.startsWith("offline_")) {
      const totalQuestions = session.questions.length;
      const answeredCount = answeredQuestionIds.size;
      const correctCount = offlineCorrectIdsRef.current.size;
      const incorrectCount = Math.max(0, totalQuestions - correctCount);
      const scorePercentage =
        totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 10000) / 100 : 0;

      if (userId && session.topic) {
        const allAnswers = session.questions
          .map((q) => {
            const ans = answerMetaByQuestionId[q.id]?.submittedAnswer;
            const oq = offlineQuestionsRef.current.get(q.id);
            return ans && oq ? { questionId: q.id, kind: oq.kind, answer: ans } : null;
          })
          .filter(Boolean);
        if (allAnswers.length > 0) {
          await enqueueSyncOperation({
            operationId: crypto.randomUUID(),
            userId,
            type: "practice_completion",
            payload: {
              sessionId: session.attemptId,
              subjectId: session.topic.subjectId,
              topicId: session.topic.id,
              startedAt: offlineStartedAtRef.current || new Date().toISOString(),
              completedAt: new Date().toISOString(),
              answers: allAnswers,
            },
            createdAt: new Date().toISOString(),
            attempts: 0,
            lastAttemptAt: null,
            nextRetryAt: null,
            status: "pending",
            lastError: null,
          });
          void requestSwBackgroundSync();
        }
      }

      const res: AnswerVerificationResult = {
        alreadyRecorded: false,
        isCorrect: false,
        attemptStatus: "completed",
        answeredCount,
        totalQuestions,
        correctCount,
        incorrectCount,
        scorePercentage,
        isQualified: scorePercentage >= (session.topic?.masteryThreshold ?? 90),
        completed: true,
        unlockedNextTopicId: null,
        activeDurationSeconds: elapsedSeconds,
      };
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
      return res;
    }

    const res = await apiFetch<AnswerVerificationResult>(
      `/api/assessments/${session.attemptId}/finish`,
      { method: "POST" }
    );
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
    return res;
  }, [session]);

  const handleFinishEarly = useCallback(async () => {
    if (!session || finishingEarly) return;
    setFinishingEarly(true);
    setSubmitError(null);
    try {
      await finalizeAttempt();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unable to finish assessment.");
    } finally {
      setFinishingEarly(false);
    }
  }, [session, finishingEarly, finalizeAttempt]);

  const handleInactivityTimeout = useCallback(async () => {
    if (!session || session.status === "completed") return;
    setExitDialogOpen(false);
    setInactivityEnded(true);
    try {
      await finalizeAttempt();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Quiz ended due to inactivity, but could not sync final state."
      );
    }
  }, [session, finalizeAttempt]);

  const {
    isOffline,
    isFullscreen,
    suppressNextExitDetection,
  } = useAssessmentSecurity({
    enabled: isActiveQuiz,
    attemptId: session?.attemptId ?? null,
    assessmentId: topicId,
    sessionId: session?.sessionId ?? null,
    securityConfig: activeSecurityConfig,
    onTerminated: (reason) => handleServerOrClientTerminated(reason),
    onPendingExitIntent: (intent) => {
      setPendingExitIntent(intent);
      setExitDialogOpen(true);
    },
  });

  const { cameraLimitation, audioLimitation } = useProctoringMonitor({
    enabled: isActiveQuiz && !session?.attemptId.startsWith("offline_"),
    attemptId: session?.attemptId ?? null,
    assessmentId: topicId,
    sessionId: session?.sessionId ?? null,
    stream: proctoringStream,
    securityConfig: activeSecurityConfig,
  });

  useEffect(() => {
    if (!isActiveQuiz && proctoringStream && session) {
      // Stop camera/mic tracks immediately once assessment finishes or terminates
      proctoringStream.getTracks().forEach((t) => t.stop());
    }
  }, [isActiveQuiz, proctoringStream, session]);

  useEffect(() => {
    return () => {
      proctoringStream?.getTracks().forEach((t) => t.stop());
    };
  }, [proctoringStream]);

  const testMediaDevices = useCallback(async () => {
    const cfg = topicInfo?.securityConfig ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG;
    if (!navigator.mediaDevices?.getUserMedia) {
      if (cfg.cameraMonitoringEnabled) setCameraPermStatus("unavailable");
      if (cfg.audioMonitoringEnabled) setMicPermStatus("unavailable");
      return;
    }
    setTestingDevices(true);
    try {
      proctoringStream?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({
        video: cfg.cameraMonitoringEnabled ? { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } } : false,
        audio: cfg.audioMonitoringEnabled,
      });
      setProctoringStream(stream);
      if (cfg.cameraMonitoringEnabled) {
        setCameraPermStatus(stream.getVideoTracks().length > 0 ? "granted" : "unavailable");
      }
      if (cfg.audioMonitoringEnabled) {
        setMicPermStatus(stream.getAudioTracks().length > 0 ? "granted" : "unavailable");
      }
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        if (cfg.cameraMonitoringEnabled) setCameraPermStatus("unavailable");
        if (cfg.audioMonitoringEnabled) setMicPermStatus("unavailable");
        setLoadError("No camera or microphone hardware was detected on this device.");
      } else {
        if (cfg.cameraMonitoringEnabled) setCameraPermStatus("denied");
        if (cfg.audioMonitoringEnabled) setMicPermStatus("denied");
        setLoadError(
          "Camera/microphone permission was blocked or dismissed. Allow access in your browser site settings and retry."
        );
      }
    } finally {
      setTestingDevices(false);
    }
  }, [topicInfo?.securityConfig, proctoringStream]);

  const handleExitQuiz = useCallback(async () => {
    if (!session || exitingQuiz) return;
    setExitingQuiz(true);
    setSubmitError(null);
    suppressNextExitDetection();
    try {
      const reason =
        pendingExitIntent?.type === "reload" || pendingExitIntent?.type === "navigate"
          ? "NAVIGATION_EXIT"
          : "USER_EXIT";
      await apiFetch(`/api/assessments/${session.attemptId}/terminate`, {
        method: "POST",
        body: JSON.stringify({
          reason,
          ...(session.sessionId ? { sessionId: session.sessionId } : {}),
        }),
      });
      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${topicId}`);
      }
      await tryExitFullscreen();
      setExitDialogOpen(false);
      if (pendingExitIntent?.type === "reload") {
        window.location.reload();
        return;
      }
      const targetHref =
        pendingExitIntent?.type === "navigate" ? pendingExitIntent.href : "/subjects";
      router.push(targetHref);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unable to terminate quiz.");
      setExitingQuiz(false);
    }
  }, [session, exitingQuiz, suppressNextExitDetection, pendingExitIntent, topicId, router]);

  const { secondsRemaining: inactivitySeconds, showInactivityWarning } = useInactivityTimeout({
    enabled: isActiveQuiz,
    onTimeout: handleInactivityTimeout,
  });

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
        if (!submitting && currentQuestion?.question_type === "mcq" && selectedOptionId) {
          e.preventDefault();
          handleVerifySubmit();
        }
        return;
      }

      if (
        !isTyping &&
        currentQuestion &&
        (!answeredQuestionIds.has(currentQuestion.id) ||
          (answerMetaByQuestionId[currentQuestion.id]?.changeCount ?? 0) < MAX_ANSWER_CHANGES) &&
        !submitting &&
        currentQuestion.question_type === "mcq"
      ) {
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
    submitting,
    selectedOptionId,
    answeredQuestionIds,
    answerMetaByQuestionId,
    setSelectedOptionId,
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

  if (!session && topicInfo) {
    const cfg = topicInfo.securityConfig ?? DEFAULT_ASSESSMENT_SECURITY_CONFIG;
    return (
      <Card className="mx-auto max-w-xl shadow-[var(--shadow-elevated)]">
        <CardHeader>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            {topicInfo.subjectTitle}
          </p>
          <CardTitle className="text-xl">{topicInfo.title}</CardTitle>
          <CardDescription>
            Choose how many questions to take (30 minimum, 100 maximum). Score{" "}
            {topicInfo.masteryThreshold}% or higher to unlock the next topic.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {loadError && <Alert variant="destructive">{loadError}</Alert>}

          {topicInfo.retakeBlocked ? (
            <Alert variant="destructive" className="space-y-1">
              <p className="font-semibold">Retake Restricted</p>
              <p className="text-xs">
                A previous attempt for this topic was terminated. Please contact an administrator
                if you believe this happened accidentally.
              </p>
            </Alert>
          ) : (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="assess-question-count" className="font-medium text-foreground">
                    Number of Questions (30 – 100)
                  </label>
                  <span className="text-muted-foreground tabular-nums">
                    {topicInfo.availableQuestionsCount} published in set
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="assess-question-count"
                    type="number"
                    min={isDeviceOffline ? Math.max(1, Math.min(30, topicInfo.availableQuestionsCount)) : 30}
                    max={100}
                    step={1}
                    className="h-10 w-28 rounded-lg border border-input bg-card px-3 text-sm tabular-nums"
                    value={selectedQuestionCount}
                    onChange={(e) => setSelectedQuestionCount(Number(e.target.value))}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[30, 50, 75, 100].map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        size="sm"
                        variant={selectedQuestionCount === preset ? "default" : "outline"}
                        onClick={() => setSelectedQuestionCount(preset)}
                        className="tabular-nums"
                      >
                        {preset}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Pre-Start Security Notice */}
              <div className="rounded-xl border border-amber-200/90 bg-amber-50/65 p-4 space-y-2.5 text-xs text-amber-950">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>Assessment Integrity Rules</span>
                </div>
                <ul className="list-disc pl-5 space-y-1 text-amber-900/90">
                  <li>Do not switch applications, switch browser tabs, or minimize the window.</li>
                  <li>
                    {cfg.strictExitTermination
                      ? "Leaving the assessment screen will immediately terminate your attempt."
                      : "Stay on the assessment screen until you submit."}
                  </li>
                  {cfg.requireFullscreen && (
                    <li>
                      Fullscreen mode is required{cfg.terminateOnFullscreenExit ? " and exiting fullscreen will terminate the attempt" : ""}.
                    </li>
                  )}
                  <li>Unanswered questions receive no marks.</li>
                  <li>Terminated assessments cannot be resumed or qualified for mastery.</li>
                  {(cfg.cameraMonitoringEnabled || cfg.audioMonitoringEnabled) && (
                    <li>
                      Camera and/or microphone monitoring is active during this assessment to detect
                      repeated suspicious patterns. Processing runs locally in your browser; no
                      continuous video/audio recordings or biometric identity profiles are stored.
                    </li>
                  )}
                </ul>

                {(cfg.cameraMonitoringEnabled || cfg.audioMonitoringEnabled) && (
                  <div className="rounded-lg border border-amber-300/70 bg-card/80 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">Device Readiness Check</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={testingDevices}
                        onClick={testMediaDevices}
                      >
                        {testingDevices ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Camera className="h-3.5 w-3.5" />
                        )}
                        Test Camera &amp; Mic
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {cfg.cameraMonitoringEnabled && (
                        <Badge variant={cameraPermStatus === "granted" ? "success" : "secondary"}>
                          <Camera className="h-3 w-3 mr-1" /> Camera: {cameraPermStatus}
                        </Badge>
                      )}
                      {cfg.audioMonitoringEnabled && (
                        <Badge variant={micPermStatus === "granted" ? "success" : "secondary"}>
                          <Mic className="h-3 w-3 mr-1" /> Mic: {micPermStatus}
                        </Badge>
                      )}
                    </div>
                  </div>
                )}

                <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={securityAcknowledged}
                    onChange={(e) => setSecurityAcknowledged(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 accent-primary"
                  />
                  <span className="font-medium text-foreground">
                    I understand these rules and am ready to start the assessment.
                  </span>
                </label>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button variant="ghost" asChild>
              <Link href="/subjects">
                <ArrowLeft className="h-4 w-4" />
                Back to Subjects
              </Link>
            </Button>
            {!topicInfo.retakeBlocked && (
              <Button
                onClick={() => startSession()}
                disabled={
                  startingQuiz ||
                  topicInfo.availableQuestionsCount === 0 ||
                  !securityAcknowledged ||
                  (cfg.requireCameraPermission && cameraPermStatus !== "granted") ||
                  (cfg.requireMicrophonePermission && micPermStatus !== "granted")
                }
              >
                {startingQuiz && <Loader2 className="h-4 w-4 animate-spin" />}
                {startingQuiz ? "Starting..." : "Start Assessment"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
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

  if (isTerminated) {
    const reasonText =
      terminatedReason === "APP_OR_TAB_EXIT"
        ? "The assessment window or tab became hidden."
        : terminatedReason === "FULLSCREEN_EXIT"
          ? "Fullscreen mode was exited during the assessment."
          : terminatedReason === "HEARTBEAT_EXPIRED"
            ? "Your active session lease expired after losing connection."
            : terminatedReason === "SESSION_CONFLICT"
              ? "Another session attempted to access this assessment."
              : "The assessment was terminated before completion.";

    return (
      <FadeSlideIn className="mx-auto max-w-xl space-y-5">
        <Card className="overflow-hidden border-destructive/30 shadow-[var(--shadow-elevated)]">
          <div className="border-b border-destructive/20 bg-red-50/70 px-6 py-5">
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" />
              <Badge variant="destructive">Attempt Terminated</Badge>
            </div>
            <h1 className="mt-3 text-xl font-bold tracking-tight text-foreground">
              Assessment Terminated
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{reasonText}</p>
          </div>
          <CardContent className="space-y-4 pt-5 text-sm">
            <p className="text-muted-foreground">
              Terminated attempts cannot be resumed, do not qualify for the {threshold}% mastery
              requirement, and are excluded from your completed assessment history. If you believe
              this occurred accidentally, please contact an administrator.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Button variant="outline" asChild>
                <Link href="/subjects">
                  <ArrowLeft className="h-4 w-4" />
                  Return to Curriculum
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </FadeSlideIn>
    );
  }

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
            {inactivityEnded && (
              <Alert variant="warning" className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">Ended due to inactivity</p>
                  <p className="mt-0.5 text-xs">
                    This quiz was automatically ended after 3 minutes of inactivity. Your saved
                    answers have been scored.
                  </p>
                </div>
              </Alert>
            )}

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

            {lastFeedback?.pendingIntegrityReview ? (
              <Alert variant="warning" className="flex items-start gap-3">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">Awaiting Verification</p>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    Your assessment has been completed and is awaiting verification. Progression to
                    any next topic will be updated once verification is complete.
                  </p>
                </div>
              </Alert>
            ) : qualified ? (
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
                onClick={() => startSession()}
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

  const isCurrentAnswered = currentQuestion ? answeredQuestionIds.has(currentQuestion.id) : false;
  const currentAnswerMeta = currentQuestion ? answerMetaByQuestionId[currentQuestion.id] : undefined;
  const currentChangeCount = currentAnswerMeta?.changeCount ?? 0;
  const remainingChanges = Math.max(0, MAX_ANSWER_CHANGES - currentChangeCount);
  const isCurrentLocked = isCurrentAnswered && remainingChanges <= 0;
  const currentPayload = currentQuestion ? getPayloadForQuestion(currentQuestion) : null;
  const hasAnswerChanged =
    isCurrentAnswered &&
    currentPayload !== null &&
    JSON.stringify(currentPayload) !== JSON.stringify(currentAnswerMeta?.submittedAnswer ?? null);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Sticky Top Status Bar (no live score/correctness shown until completion) */}
      <div className="sticky top-14 z-30 lg:top-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/90 bg-card px-5 py-3.5 shadow-[var(--shadow-surface)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => {
                setPendingExitIntent({ type: "navigate", href: "/subjects" });
                setExitDialogOpen(true);
              }}
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3 w-3" />
              Curriculum
            </button>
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
            <span>≥ {threshold}% · Equal marks</span>
          </div>
          <div
            className={cn(
              "inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-sm sm:text-base font-bold tracking-tight",
              remainingSeconds !== null && remainingSeconds <= 30
                ? "border-red-300 bg-red-50 text-red-700"
                : "border-primary/30 bg-accent/70 text-foreground"
            )}
            title={
              remainingSeconds !== null
                ? "Total time remaining"
                : "Elapsed active study time"
            }
          >
            <Clock className="h-4 w-4 shrink-0 text-primary" />
            <span className="tabular-nums">
              {remainingSeconds !== null
                ? formatDuration(remainingSeconds)
                : formatDuration(elapsedSeconds)}
            </span>
          </div>
          <div className="rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs sm:text-sm font-semibold tabular-nums text-foreground">
            {session.answeredCount} / {session.totalQuestions} saved
          </div>
          {proctoringStream && (
            <Badge
              variant={cameraLimitation || audioLimitation ? "warning" : "secondary"}
              className="hidden md:inline-flex text-[11px]"
              title={cameraLimitation || audioLimitation || "Local monitoring active"}
            >
              <Camera className="h-3 w-3 mr-1" />
              {cameraLimitation || audioLimitation ? "Monitoring Limited" : "Monitored"}
            </Badge>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setPendingExitIntent({ type: "exit" });
              setExitDialogOpen(true);
            }}
            disabled={finishingEarly || exitingQuiz}
            className="text-muted-foreground hover:text-destructive hover:border-destructive/40"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Exit Quiz</span>
          </Button>
          {activeSecurityConfig.requireFullscreen &&
            isFullscreenSupported() &&
            !isFullscreen && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void tryEnterFullscreen()}
                title="Enter fullscreen"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            )}
        </div>
      </div>

      {isOffline && (
        <Alert variant="warning" className="flex items-center gap-2.5 text-xs">
          <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Connection lost. Your previously confirmed answers are preserved; reconnect to submit
            new responses.
          </span>
        </Alert>
      )}

      {showInactivityWarning && (
        <Alert variant="warning" className="flex items-center gap-2.5 text-xs">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            No activity detected. This quiz will end automatically in{" "}
            <strong className="tabular-nums">{inactivitySeconds}s</strong>.
          </span>
        </Alert>
      )}

      {/* Question Card */}
      {currentQuestion && (
        <AnimatedQuestionTransition questionKey={currentQuestion.id}>
          <Card className="relative isolate z-0 overflow-hidden shadow-[var(--shadow-elevated)]">
            <AssessmentWatermark
              studentName={session.studentDisplayName ?? "Student"}
              assessmentId={topicId}
              sessionId={session.sessionId ?? session.attemptId}
              visible={activeSecurityConfig.showWatermark}
            />
            <CardContent className="relative z-20 space-y-6 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span className="tabular-nums">
                  Question <strong className="text-foreground">{currentIndex + 1}</strong> of{" "}
                  {session.totalQuestions}
                </span>
              </div>

              <QuestionRenderer
                question={currentQuestion}
                disabled={submitting || isCurrentLocked || isOffline}
                protectedMode={true}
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

              {isCurrentAnswered && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-accent/45 px-3.5 py-2.5 text-xs font-medium text-foreground">
                  <div className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-primary" />
                    <span>
                      {isCurrentLocked
                        ? "Answer locked — maximum of 2 changes used."
                        : `Answer saved (${remainingChanges} ${remainingChanges === 1 ? "change" : "changes"} remaining).`}
                    </span>
                  </div>
                  {!isCurrentLocked && (
                    <span className="text-[11px] text-muted-foreground">
                      Select a new answer and click Update Answer
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
                <p className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground">
                  {currentQuestion.question_type === "mcq" && !isCurrentLocked ? (
                    <>
                      <span>Press</span>
                      <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                        A–D
                      </kbd>
                      <span>to select,</span>
                      <kbd className="inline-flex items-center gap-0.5 rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                        Enter <CornerDownLeft className="h-2.5 w-2.5" />
                      </kbd>
                      <span>to {isCurrentAnswered ? "update" : "save"}</span>
                    </>
                  ) : (
                    <span>Use the numbered boxes below to jump between questions</span>
                  )}
                </p>

                <div className="ml-auto flex flex-wrap gap-2.5">
                  {!isCurrentAnswered && (
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      onClick={handleSkipQuestion}
                      disabled={submitting || session.questions.length <= 1}
                    >
                      <SkipForward className="h-4 w-4" />
                      Skip
                    </Button>
                  )}

                  {!isCurrentAnswered ? (
                    <Button size="lg" onClick={handleVerifySubmit} disabled={submitting}>
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {submitting ? "Saving..." : "Save & Next"}
                    </Button>
                  ) : (
                    <>
                      {!isCurrentLocked && (
                        <Button
                          size="lg"
                          onClick={handleVerifySubmit}
                          disabled={submitting || !hasAnswerChanged}
                        >
                          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                          {submitting ? "Updating..." : "Update Answer"}
                        </Button>
                      )}
                      <Button
                        size="lg"
                        variant="outline"
                        onClick={() => {
                          const nextIdx = findNextUnansweredIndex(currentIndex, answeredQuestionIds);
                          if (nextIdx >= 0) goToQuestion(nextIdx);
                          else if (currentIndex + 1 < session.questions.length) {
                            goToQuestion(currentIndex + 1);
                          }
                        }}
                      >
                        Next Question
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </>
                  )}

                  {session.answeredCount > 0 && session.answeredCount < session.totalQuestions && (
                    <Button
                      type="button"
                      size="lg"
                      variant="secondary"
                      disabled={finishingEarly || submitting}
                      onClick={handleFinishEarly}
                    >
                      {finishingEarly ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Flag className="h-4 w-4" />
                      )}
                      Finish Assessment
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </AnimatedQuestionTransition>
      )}

      {/* Numbered Question Navigator Beneath Question Card */}
      <Card className="border-border/80 bg-card/85">
        <CardContent className="space-y-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-semibold uppercase tracking-[0.05em] text-foreground">
              Question Navigator
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" /> Current
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600/20 border border-emerald-600/40" />{" "}
                Answered
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-amber-500 bg-amber-50" />{" "}
                Skipped
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2" role="navigation" aria-label="Question numbers">
            {session.questions.map((q, idx) => {
              const isCurrent = idx === currentIndex;
              const isAnswered = answeredQuestionIds.has(q.id);
              const isSkipped = !isAnswered && skippedQuestionIds.has(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => goToQuestion(idx)}
                  aria-current={isCurrent ? "step" : undefined}
                  aria-label={`Go to question ${idx + 1}${isAnswered ? " (answered)" : isSkipped ? " (skipped)" : ""}`}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-semibold tabular-nums transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isCurrent
                      ? "border-primary bg-primary text-primary-foreground shadow-xs ring-2 ring-primary/25"
                      : isAnswered
                        ? "border-emerald-600/35 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                        : isSkipped
                          ? "border-dashed border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100"
                          : "border-border bg-card text-foreground hover:bg-secondary"
                  )}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={exitDialogOpen}
        onOpenChange={(open) => {
          setExitDialogOpen(open);
          if (!open) setPendingExitIntent(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {pendingExitIntent?.type === "reload"
                ? "Reload Assessment?"
                : "Exit Assessment?"}
            </DialogTitle>
            <DialogDescription>
              Leaving or reloading the assessment may result in termination. Terminated attempts
              cannot be resumed and will not appear in your history.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setExitDialogOpen(false);
                setPendingExitIntent(null);
              }}
              disabled={exitingQuiz}
            >
              Continue Assessment
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleExitQuiz}
              disabled={exitingQuiz}
            >
              {exitingQuiz ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogOut className="h-4 w-4" />
              )}
              {exitingQuiz ? "Terminating..." : "Exit Assessment"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
