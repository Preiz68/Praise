"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  WifiOff,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { QuestionRenderer } from "@/components/assessment/QuestionRenderer";
import { useQuestionAnswerState } from "@/hooks/useQuestionAnswerState";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useAppUser } from "@/components/providers/UserContext";
import {
  enqueueSyncOperation,
  getUserPracticeSessions,
  getUserQuestionsByIds,
  getUserQuestionsBySubject,
  getUserQuestionSets,
  getUserSubjects,
  getUserTopics,
  savePracticeSession,
} from "@/lib/offline/db";
import { flushSyncQueue } from "@/lib/offline/sync-engine";
import { gradeQuestionsLocally } from "@/lib/offline/local-grader";
import { requestSwBackgroundSync } from "@/lib/pwa/sw-bridge";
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
  displayIndex: number,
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
    display_order: displayIndex + 1,
    marks: q.marks,
    options,
    images: q.images,
    requires_unit: q.requiresUnit,
    max_length: q.maxLength,
    allocated_seconds: q.allocatedSeconds,
    essay_constraints: q.essayConstraints,
  };
}

export function OfflinePracticeRunner() {
  const user = useAppUser();
  const userId = user?.userId ?? "";
  const { isOnline } = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const [subjects, setSubjects] = useState<OfflineSubjectRecord[]>([]);
  const [topics, setTopics] = useState<OfflineTopicRecord[]>([]);
  const [sets, setSets] = useState<OfflineQuestionSetRecord[]>([]);
  const [sessions, setSessions] = useState<OfflinePracticeSessionRecord[]>([]);

  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("");
  const [questionCount, setQuestionCount] = useState(20);
  const [error, setError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [activeSession, setActiveSession] = useState<OfflinePracticeSessionRecord | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<OfflineQuestionRecord[]>([]);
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

  const loadLocalData = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    try {
      const [subs, tops, qSets, sess] = await Promise.all([
        getUserSubjects(userId),
        getUserTopics(userId),
        getUserQuestionSets(userId),
        getUserPracticeSessions(userId),
      ]);
      setSubjects(subs);
      setTopics(tops);
      setSets(qSets.filter((s) => !s.isWithdrawn && s.offlinePolicy !== "disabled"));
      setSessions(sess);
      if (subs.length > 0 && !selectedSubjectId) {
        setSelectedSubjectId(subs[0]!.id);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, selectedSubjectId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadLocalData();
    });
    const onUpdated = () => void loadLocalData();
    window.addEventListener("praevail:sync-updated", onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("praevail:sync-updated", onUpdated);
    };
  }, [loadLocalData]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (activeSession?.status === "in_progress") {
      window.sessionStorage.setItem("praevail_active_practice_session", "1");
    } else {
      window.sessionStorage.removeItem("praevail_active_practice_session");
    }
    return () => {
      window.sessionStorage.removeItem("praevail_active_practice_session");
    };
  }, [activeSession?.status]);

  const effectiveSubjectId = selectedSubjectId || subjects[0]?.id || "";
  const filteredTopics = useMemo(
    () => topics.filter((t) => t.subjectId === effectiveSubjectId),
    [topics, effectiveSubjectId]
  );
  const downloadedSetsForSubject = useMemo(
    () =>
      sets.filter(
        (s) =>
          s.subjectId === effectiveSubjectId &&
          (!selectedTopicId || s.topicId === selectedTopicId)
      ),
    [sets, effectiveSubjectId, selectedTopicId]
  );

  function hydrateInputsFromAnswer(ans: SubmittedAnswerPayload | undefined) {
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

  async function handleStartOfflineSession() {
    if (!userId || !effectiveSubjectId) return;
    setError(null);
    setSyncNotice(null);

    const allForSubject = await getUserQuestionsBySubject(userId, effectiveSubjectId);
    const pool = selectedTopicId
      ? allForSubject.filter((q) => q.topicId === selectedTopicId)
      : allForSubject;

    if (pool.length === 0) {
      setError(
        "This question set has not been downloaded yet. Connect to the internet and synchronize to access it offline."
      );
      return;
    }

    const chosen = pool.slice(0, Math.min(pool.length, Math.max(1, questionCount)));
    const subjectTitle =
      subjects.find((s) => s.id === effectiveSubjectId)?.title ?? "Downloaded Practice";
    const now = new Date().toISOString();
    const newSession: OfflinePracticeSessionRecord = {
      key: `${userId}::${crypto.randomUUID()}`,
      userId,
      sessionId: crypto.randomUUID(),
      subjectId: effectiveSubjectId,
      topicId: selectedTopicId || null,
      setId: downloadedSetsForSubject[0]?.id ?? null,
      title: `${subjectTitle} (Offline Practice)`,
      status: "in_progress",
      questionIds: chosen.map((q) => q.id),
      answers: {},
      currentIndex: 0,
      startedAt: now,
      updatedAt: now,
      completedAt: null,
      syncStatus: "local_only",
    };

    await savePracticeSession(newSession);
    setActiveSession(newSession);
    setActiveQuestions(chosen);
    setCurrentIndex(0);
    resetAnswerInputs();
    await loadLocalData();
  }

  async function handleResumeSession(sess: OfflinePracticeSessionRecord) {
    if (!userId) return;
    setError(null);
    const [practiceQs, currQs] = await Promise.all([
      getUserQuestionsByIds(userId, "practice", sess.questionIds),
      getUserQuestionsByIds(userId, "curriculum", sess.questionIds),
    ]);
    const byId = new Map([...practiceQs, ...currQs].map((q) => [q.id, q]));
    const ordered = sess.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is OfflineQuestionRecord => Boolean(q));

    if (ordered.length === 0) {
      setError("Downloaded questions for this session are no longer available locally.");
      return;
    }

    const idx = Math.min(sess.currentIndex, ordered.length - 1);
    setActiveSession(sess);
    setActiveQuestions(ordered);
    setCurrentIndex(idx);
    hydrateInputsFromAnswer(sess.answers[ordered[idx]!.id]);
  }

  async function persistCurrentAnswer(nextIndex?: number) {
    if (!activeSession) return;
    const currentQ = activeQuestions[currentIndex];
    if (!currentQ) return;
    const dto = toSanitizedDto(currentQ, currentIndex);
    const payload = getPayloadForQuestion(dto);

    const updatedAnswers = { ...activeSession.answers };
    if (payload) {
      updatedAnswers[currentQ.id] = payload;
    }

    const targetIndex = nextIndex !== undefined ? nextIndex : currentIndex;
    const updated: OfflinePracticeSessionRecord = {
      ...activeSession,
      answers: updatedAnswers,
      currentIndex: targetIndex,
      updatedAt: new Date().toISOString(),
    };
    await savePracticeSession(updated);
    setActiveSession(updated);
    return updated;
  }

  async function handleNavigate(targetIdx: number) {
    if (!activeSession || targetIdx < 0 || targetIdx >= activeQuestions.length) return;
    const updated = await persistCurrentAnswer(targetIdx);
    setCurrentIndex(targetIdx);
    const targetQ = activeQuestions[targetIdx];
    hydrateInputsFromAnswer(targetQ ? updated?.answers[targetQ.id] : undefined);
  }

  async function handleCompleteOfflineSession() {
    if (!activeSession || !userId) return;
    const updated = (await persistCurrentAnswer()) ?? activeSession;
    const answeredEntries = activeQuestions
      .map((q) => {
        const ans = updated.answers[q.id];
        return ans ? { questionId: q.id, kind: q.kind, answer: ans } : null;
      })
      .filter(
        (x): x is { questionId: string; kind: OfflineQuestionRecord["kind"]; answer: SubmittedAnswerPayload } =>
          Boolean(x)
      );

    if (answeredEntries.length === 0) {
      setError("Please answer at least one question before finishing practice.");
      return;
    }

    const provisionalSummary = await gradeQuestionsLocally(activeQuestions, updated.answers);

    const completedAt = new Date().toISOString();
    const operationId = crypto.randomUUID();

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
      operationId,
      userId,
      type: "practice_completion",
      payload: {
        sessionId: completedSession.sessionId,
        subjectId: completedSession.subjectId,
        topicId: completedSession.topicId,
        startedAt: completedSession.startedAt,
        completedAt,
        answers: answeredEntries,
      },
      createdAt: completedAt,
      attempts: 0,
      lastAttemptAt: null,
      nextRetryAt: null,
      status: "pending",
      lastError: null,
    });

    setActiveSession(completedSession);
    resetAnswerInputs();

    if (isOnline) {
      const result = await flushSyncQueue(userId);
      if (result.syncedCount > 0) {
        setSyncNotice(
          "Offline practice submitted and graded by the server. Official topic mastery and rankings remain governed by formal assessments."
        );
      } else {
        setSyncNotice(
          "Practice saved locally and queued for synchronization when connection stabilizes."
        );
      }
    } else {
      void requestSwBackgroundSync();
      setSyncNotice(
        `Provisional Offline Score: ${formatPercent(provisionalSummary.scorePercentage)} (${provisionalSummary.correctCount}/${provisionalSummary.totalQuestions} correct). Saved locally and queued for server verification when you reconnect.`
      );
    }

    await loadLocalData();
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Loading downloaded question bank...
        </CardContent>
      </Card>
    );
  }

  if (activeSession && activeSession.status === "in_progress" && activeQuestions[currentIndex]) {
    const q = activeQuestions[currentIndex]!;
    const dto = toSanitizedDto(q, currentIndex, `${activeSession.sessionId}:${q.id}`);
    const answeredCount = activeQuestions.filter((item) => Boolean(activeSession.answers[item.id])).length;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-2.5">
            <Badge variant="warning" className="gap-1">
              <CloudOff className="h-3 w-3" />
              Offline Practice
            </Badge>
            <span className="text-sm font-semibold text-foreground">
              Question {currentIndex + 1} of {activeQuestions.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {answeredCount}/{activeQuestions.length} answered (saved locally)
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await persistCurrentAnswer();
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

              <div className="flex items-center gap-2">
                {currentIndex < activeQuestions.length - 1 ? (
                  <Button onClick={() => void handleNavigate(currentIndex + 1)}>
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button onClick={() => void handleCompleteOfflineSession()}>
                    <CheckCircle2 className="h-4 w-4" />
                    Finish &amp; Save Practice
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && <Alert variant="destructive">{error}</Alert>}
      {syncNotice && <Alert variant="success">{syncNotice}</Alert>}

      {subjects.length === 0 || sets.length === 0 ? (
        <EmptyState
          icon={<WifiOff className="h-5 w-5" />}
          title="No downloaded question sets yet"
          description="This question set has not been downloaded yet. Connect to the internet and synchronize from your Dashboard to access questions offline."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Practice Downloaded Questions</CardTitle>
            <CardDescription>
              Zero mobile data required. Answers are saved locally and graded by the server once
              synchronized.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="offline-subject">Downloaded Subject</Label>
                <select
                  id="offline-subject"
                  value={effectiveSubjectId}
                  onChange={(e) => {
                    setSelectedSubjectId(e.target.value);
                    setSelectedTopicId("");
                  }}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="offline-topic">Topic (Optional)</Label>
                <select
                  id="offline-topic"
                  value={selectedTopicId}
                  onChange={(e) => setSelectedTopicId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">All downloaded topics</option>
                  {filteredTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="offline-count">Questions</Label>
                <select
                  id="offline-count"
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value={10}>10 questions</option>
                  <option value={20}>20 questions</option>
                  <option value={30}>30 questions</option>
                  <option value={50}>50 questions</option>
                </select>
              </div>
            </div>

            {downloadedSetsForSubject.length === 0 ? (
              <Alert>
                This question set has not been downloaded yet. Connect to the internet and
                synchronize to access it offline.
              </Alert>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-muted-foreground">
                  {downloadedSetsForSubject.reduce((sum, s) => sum + s.questionCount, 0)} questions
                  available offline for this selection.
                </p>
                <Button onClick={() => void handleStartOfflineSession()}>
                  <Play className="h-4 w-4" />
                  Start Offline Practice
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {sessions.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">Local Practice Sessions</CardTitle>
              <CardDescription>
                In-progress sessions can be resumed offline. Completed sessions sync automatically.
              </CardDescription>
            </div>
            {isOnline && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await flushSyncQueue(userId);
                  await loadLocalData();
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Pending
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-2.5">
            {sessions.slice(0, 6).map((sess) => (
              <div
                key={sess.sessionId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 p-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">{sess.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {Object.keys(sess.answers).length}/{sess.questionIds.length} answered •{" "}
                    {sess.status === "in_progress"
                      ? "In progress (local)"
                      : sess.syncStatus === "synced" && sess.serverSummary
                      ? `Synced • Server score: ${formatPercent(sess.serverSummary.scorePercentage)}`
                      : sess.provisionalSummary
                      ? `Provisional Offline Score: ${formatPercent(sess.provisionalSummary.scorePercentage)} (${sess.provisionalSummary.correctCount}/${sess.provisionalSummary.totalQuestions}) • Pending sync`
                      : "Completed offline • Pending server sync"}
                  </p>
                </div>
                {sess.status === "in_progress" ? (
                  <Button size="sm" variant="outline" onClick={() => void handleResumeSession(sess)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Resume
                  </Button>
                ) : (
                  <Badge variant={sess.syncStatus === "synced" ? "success" : "warning"}>
                    {sess.syncStatus === "synced" ? "Synced" : "Pending Sync"}
                  </Badge>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
