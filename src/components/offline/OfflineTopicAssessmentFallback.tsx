"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  Play,
  RotateCcw,
  Save,
  WifiOff,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { QuestionRenderer } from "@/components/assessment/QuestionRenderer";
import { useQuestionAnswerState } from "@/hooks/useQuestionAnswerState";
import { useAppUser } from "@/components/providers/UserContext";
import {
  enqueueSyncOperation,
  getUserPracticeSessions,
  getUserQuestionsByIds,
  getUserQuestionsForSet,
  getUserQuestionSets,
  getUserSubjects,
  getUserTopics,
  savePracticeSession,
} from "@/lib/offline/db";
import { requestSwBackgroundSync } from "@/lib/pwa/sw-bridge";
import { gradeQuestionsLocally } from "@/lib/offline/local-grader";
import { formatPercent } from "@/lib/utils/format";
import { shuffleMcqOptions } from "@/lib/utils/shuffle";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";
import type {
  OfflinePracticeSessionRecord,
  OfflineQuestionRecord,
  OfflineQuestionSetRecord,
  OfflineSubjectRecord,
  OfflineTopicRecord,
} from "@/types/offline";

function toSanitizedDto(
  q: OfflineQuestionRecord,
  idx: number,
  seed?: string
): SanitizedQuestionDTO {
  const options =
    (q.questionType === "mcq" || q.questionType === "multiple_select") && seed
      ? shuffleMcqOptions(q.options, seed)
      : q.options;
  return {
    id: q.id,
    question_type: q.questionType,
    prompt_markdown: q.promptMarkdown,
    difficulty: q.difficulty,
    display_order: idx + 1,
    marks: q.marks,
    options,
    images: q.images,
    requires_unit: q.requiresUnit,
    max_length: q.maxLength,
    allocated_seconds: q.allocatedSeconds,
    essay_constraints: q.essayConstraints,
  };
}

export function OfflineTopicAssessmentFallback({ topicId }: { topicId: string }) {
  const user = useAppUser();
  const userId = user?.userId ?? "";

  const [loading, setLoading] = useState(true);
  const [topic, setTopic] = useState<OfflineTopicRecord | null>(null);
  const [subject, setSubject] = useState<OfflineSubjectRecord | null>(null);
  const [questionSet, setQuestionSet] = useState<OfflineQuestionSetRecord | null>(null);
  const [questions, setQuestions] = useState<OfflineQuestionRecord[]>([]);
  const [resumableSession, setResumableSession] = useState<OfflinePracticeSessionRecord | null>(
    null
  );
  const [pastSessions, setPastSessions] = useState<OfflinePracticeSessionRecord[]>([]);
  const [activeSession, setActiveSession] = useState<OfflinePracticeSessionRecord | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [completedNotice, setCompletedNotice] = useState<string | null>(null);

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

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      Promise.resolve().then(() => {
        if (!cancelled) setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }

    Promise.all([
      getUserTopics(userId),
      getUserSubjects(userId),
      getUserQuestionSets(userId),
      getUserPracticeSessions(userId),
    ])
      .then(async ([topics, subjects, sets, sessions]) => {
        if (cancelled) return;
        const foundTopic = topics.find((t) => t.id === topicId) ?? null;
        setTopic(foundTopic);
        if (foundTopic) {
          setSubject(subjects.find((s) => s.id === foundTopic.subjectId) ?? null);
        }

        const matchingSet =
          sets.find(
            (s) =>
              s.topicId === topicId &&
              s.kind === "curriculum" &&
              !s.isWithdrawn &&
              s.offlinePolicy !== "disabled"
          ) ??
          sets.find(
            (s) =>
              s.topicId === topicId &&
              !s.isWithdrawn &&
              s.offlinePolicy !== "disabled"
          ) ??
          null;

        setQuestionSet(matchingSet);

        if (matchingSet) {
          const qs = await getUserQuestionsForSet(userId, matchingSet.kind, matchingSet.id);
          if (!cancelled) setQuestions(qs);
        }

        const topicSessions = sessions.filter((s) => s.topicId === topicId);
        const inProgress = topicSessions.find((s) => s.status === "in_progress") ?? null;
        const completed = topicSessions.filter((s) => s.status === "completed");
        if (!cancelled) {
          setResumableSession(inProgress);
          setPastSessions(completed);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, topicId]);

  function hydrateInputs(ans: SubmittedAnswerPayload | undefined) {
    resetAnswerInputs();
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
  }

  async function handleStart() {
    if (!userId || !topic || !questionSet || questions.length === 0) return;
    setError(null);
    setCompletedNotice(null);
    const now = new Date().toISOString();
    const sessionId = crypto.randomUUID();
    const newSession: OfflinePracticeSessionRecord = {
      key: `${userId}::${sessionId}`,
      userId,
      sessionId,
      subjectId: questionSet.subjectId,
      topicId: topic.id,
      setId: questionSet.id,
      title: `${topic.title} (Offline Topic Exam)`,
      status: "in_progress",
      questionIds: questions.map((q) => q.id),
      answers: {},
      currentIndex: 0,
      startedAt: now,
      updatedAt: now,
      completedAt: null,
      syncStatus: "local_only",
    };
    await savePracticeSession(newSession);
    setActiveSession(newSession);
    setCurrentIndex(0);
    resetAnswerInputs();
  }

  async function handleResume() {
    if (!userId || !resumableSession) return;
    setError(null);
    const [practiceQs, currQs] = await Promise.all([
      getUserQuestionsByIds(userId, "practice", resumableSession.questionIds),
      getUserQuestionsByIds(userId, "curriculum", resumableSession.questionIds),
    ]);
    const byId = new Map([...practiceQs, ...currQs].map((q) => [q.id, q]));
    const ordered = resumableSession.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is OfflineQuestionRecord => Boolean(q));

    if (ordered.length === 0) {
      setError("Downloaded questions for this session are no longer available locally.");
      return;
    }

    setQuestions(ordered);
    const idx = Math.min(resumableSession.currentIndex, ordered.length - 1);
    setActiveSession(resumableSession);
    setCurrentIndex(idx);
    hydrateInputs(resumableSession.answers[ordered[idx]!.id]);
  }

  async function persistAnswer(nextIndex?: number) {
    if (!activeSession || !questions[currentIndex]) return activeSession;
    const currentQ = questions[currentIndex]!;
    const dto = toSanitizedDto(currentQ, currentIndex);
    const payload = getPayloadForQuestion(dto);
    const updatedAnswers = { ...activeSession.answers };
    if (payload) {
      updatedAnswers[currentQ.id] = payload;
    }
    const targetIdx = nextIndex !== undefined ? nextIndex : currentIndex;
    const updated: OfflinePracticeSessionRecord = {
      ...activeSession,
      answers: updatedAnswers,
      currentIndex: targetIdx,
      updatedAt: new Date().toISOString(),
    };
    await savePracticeSession(updated);
    setActiveSession(updated);
    return updated;
  }

  async function handleNavigate(targetIdx: number) {
    if (!activeSession || targetIdx < 0 || targetIdx >= questions.length) return;
    const updated = await persistAnswer(targetIdx);
    setCurrentIndex(targetIdx);
    hydrateInputs(questions[targetIdx] ? updated?.answers[questions[targetIdx]!.id] : undefined);
  }

  async function handleFinish() {
    if (!activeSession || !userId) return;
    const updated = (await persistAnswer()) ?? activeSession;
    const entries = questions
      .map((q) => {
        const ans = updated.answers[q.id];
        return ans ? { questionId: q.id, kind: q.kind, answer: ans } : null;
      })
      .filter(
        (x): x is { questionId: string; kind: OfflineQuestionRecord["kind"]; answer: SubmittedAnswerPayload } =>
          Boolean(x)
      );

    if (entries.length === 0) {
      setError("Please answer at least one question before submitting.");
      return;
    }

    const provisionalSummary = await gradeQuestionsLocally(questions, updated.answers);

    const completedAt = new Date().toISOString();
    const completedSession: OfflinePracticeSessionRecord = {
      ...updated,
      status: "completed",
      completedAt,
      updatedAt: completedAt,
      syncStatus: "pending_sync",
      provisionalSummary,
    };
    await savePracticeSession(completedSession);
    await enqueueSyncOperation({
      operationId: crypto.randomUUID(),
      userId,
      type: "practice_completion",
      payload: {
        sessionId: completedSession.sessionId,
        subjectId: completedSession.subjectId,
        topicId: completedSession.topicId,
        startedAt: completedSession.startedAt,
        completedAt,
        answers: entries,
      },
      createdAt: completedAt,
      attempts: 0,
      lastAttemptAt: null,
      nextRetryAt: null,
      status: "pending",
      lastError: null,
    });

    void requestSwBackgroundSync();
    setActiveSession(null);
    setResumableSession(null);
    setPastSessions((prev) => [completedSession, ...prev]);
    setCompletedNotice(
      `Provisional Offline Score: ${formatPercent(provisionalSummary.scorePercentage)} (${provisionalSummary.correctCount}/${provisionalSummary.totalQuestions} correct). Saved locally and queued for final server verification when you reconnect.`
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl py-8 text-center text-sm text-muted-foreground">
        Loading downloaded topic questions...
      </div>
    );
  }

  if (activeSession && questions[currentIndex]) {
    const q = questions[currentIndex]!;
    const dto = toSanitizedDto(q, currentIndex, `${activeSession.sessionId}:${q.id}`);
    const answeredCount = questions.filter((item) => Boolean(activeSession.answers[item.id])).length;

    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-2.5">
            <Badge variant="warning" className="gap-1">
              <CloudOff className="h-3 w-3" />
              Offline Topic Mode
            </Badge>
            <span className="text-sm font-semibold text-foreground">
              Question {currentIndex + 1} of {questions.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {answeredCount}/{questions.length} answered
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await persistAnswer();
                setActiveSession(null);
              }}
            >
              <Save className="h-3.5 w-3.5" />
              Save &amp; Exit
            </Button>
          </div>
        </div>

        <Card>
          <CardContent className="pt-6 space-y-6">
            <QuestionRenderer
              question={dto}
              selectedOptionId={selectedOptionId}
              onSelectOption={setSelectedOptionId}
              textAnswer={textAnswer}
              onChangeTextAnswer={setTextAnswer}
              numericValue={numericValue}
              onChangeNumericValue={setNumericValue}
              unitValue={unitValue}
              onChangeUnitValue={setUnitValue}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
              <Button
                variant="outline"
                disabled={currentIndex === 0}
                onClick={() => void handleNavigate(currentIndex - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>

              {currentIndex < questions.length - 1 ? (
                <Button onClick={() => void handleNavigate(currentIndex + 1)}>
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button onClick={() => void handleFinish()}>
                  <CheckCircle2 className="h-4 w-4" />
                  Finish &amp; Save Offline
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/subjects">
          <ArrowLeft className="h-4 w-4" />
          Back to Subjects
        </Link>
      </Button>

      {error && <Alert variant="destructive">{error}</Alert>}
      {completedNotice && <Alert variant="success">{completedNotice}</Alert>}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Badge variant="warning" className="gap-1">
              <WifiOff className="h-3 w-3" />
              Offline Mode
            </Badge>
            {subject && <Badge variant="secondary">{subject.title}</Badge>}
          </div>
          <CardTitle className="pt-1">{topic?.title ?? "Topic Questions"}</CardTitle>
          <CardDescription>
            {questionSet && questions.length > 0
              ? `${questions.length} downloaded questions available offline. Answers are saved locally and synced for server grading when you reconnect.`
              : "This topic has not been downloaded yet, or offline access was disabled for an admin-organized quiz."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {questionSet && questions.length > 0 ? (
            <div className="flex flex-wrap gap-2.5">
              {resumableSession && (
                <Button variant="outline" onClick={() => void handleResume()}>
                  <RotateCcw className="h-4 w-4" />
                  Resume Saved Session
                </Button>
              )}
              <Button onClick={() => void handleStart()}>
                <Play className="h-4 w-4" />
                Start Offline Topic Questions
              </Button>
            </div>
          ) : (
            <Button variant="outline" asChild>
              <Link href="/dashboard">Go to Dashboard to Sync</Link>
            </Button>
          )}
        </CardContent>
      </Card>

      {pastSessions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Offline Topic Results</CardTitle>
            <CardDescription>
              Results are graded by the server as soon as your device reconnects.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {pastSessions.slice(0, 5).map((sess) => (
              <div
                key={sess.sessionId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 p-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">{sess.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {sess.syncStatus === "synced" && sess.serverSummary
                      ? `Verified Score: ${formatPercent(sess.serverSummary.scorePercentage)} (${sess.serverSummary.correctCount}/${sess.serverSummary.totalQuestions} correct)`
                      : sess.provisionalSummary
                        ? `Provisional Offline Score: ${formatPercent(sess.provisionalSummary.scorePercentage)} (${sess.provisionalSummary.correctCount}/${sess.provisionalSummary.totalQuestions} correct) • Pending server verification`
                        : `${Object.keys(sess.answers).length}/${sess.questionIds.length} answered • Waiting for internet to grade`}
                  </p>
                </div>
                <Badge variant={sess.syncStatus === "synced" ? "success" : "warning"}>
                  {sess.syncStatus === "synced"
                    ? "Verified"
                    : sess.provisionalSummary
                      ? "Provisional"
                      : "Pending Grading"}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
