import crypto from "node:crypto";
import { getAdminDb } from "@/lib/firebase/admin";
import { chunkArray, mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import { fetchSanitizedQuestionsByIds } from "@/modules/question-bank/service";
import { fetchSanitizedPracticeQuestions } from "@/modules/practice/service";
import {
  mapAcceptedAnswerDoc,
  verifySubmittedAnswer,
  type AcceptedAnswerRecord,
} from "@/modules/answer-verification";
import { calculatePercentage } from "@/modules/scoring-engine";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";
import type {
  OfflineAvailabilityPolicy,
  QuestionSetKind,
  SyncManifestResponse,
  SyncManifestSetItem,
} from "@/types/offline";

export function computeSyncChecksum(parts: Array<string | number | boolean | null | undefined>): string {
  return crypto
    .createHash("sha256")
    .update(parts.map((p) => String(p ?? "")).join("|"))
    .digest("hex")
    .slice(0, 16);
}

export async function bumpQuestionSetVersion(
  setId: string,
  kind: QuestionSetKind
): Promise<number> {
  const db = getAdminDb();
  const collectionName = kind === "practice" ? "practice_question_sets" : "question_sets";
  const ref = db.collection(collectionName).doc(setId);
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 1;
    const currentVersion = Number(snap.data()?.version ?? 1);
    const nextVersion = currentVersion + 1;
    const checksum = computeSyncChecksum([setId, kind, nextVersion, now]);
    tx.update(ref, {
      version: nextVersion,
      content_checksum: checksum,
      updated_at: now,
    });
    return nextVersion;
  });
}

function resolveOfflinePolicy(
  raw: unknown,
  kind: QuestionSetKind
): OfflineAvailabilityPolicy {
  if (raw === "disabled" || raw === "practice_only" || raw === "offline_assessment") {
    // Practice sets cannot be formal offline assessments
    if (kind === "practice" && raw === "offline_assessment") {
      return "practice_only";
    }
    return raw;
  }
  // Default: all published question sets are available for offline practice unless an admin explicitly disables them (e.g. for an organized quiz)
  return "practice_only";
}

export async function getStudentSyncManifest(studentId: string): Promise<SyncManifestResponse> {
  const db = getAdminDb();
  const [
    subjectsSnap,
    topicsSnap,
    unlocksSnap,
    practiceSetsSnap,
    curriculumSetsSnap,
  ] = await Promise.all([
    db.collection("subjects").where("is_published", "==", true).get(),
    db.collection("topics").where("is_published", "==", true).get(),
    db.collection("permanent_topic_unlocks").where("student_id", "==", studentId).get(),
    db.collection("practice_question_sets").where("is_published", "==", true).get(),
    db.collection("question_sets").where("is_published", "==", true).get(),
  ]);

  const unlockedTopicIds = new Set(
    unlocksSnap.docs.map((d) => String(d.data().topic_id ?? ""))
  );

  const subjects = mapSnapDocs(subjectsSnap.docs)
    .filter((s) => !s.is_archived)
    .sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0))
    .map((s) => ({
      id: s.id,
      title: String(s.title ?? ""),
      slug: String(s.slug ?? ""),
      subjectCode: String(s.subject_code ?? ""),
      icon: (s.icon as string | null) ?? null,
      description: String(s.description ?? ""),
      displayOrder: Number(s.display_order ?? 0),
      updatedAt: String(s.updated_at ?? s.created_at ?? ""),
    }));

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const topics = mapSnapDocs(topicsSnap.docs)
    .filter((t) => !t.is_archived && subjectMap.has(String(t.subject_id ?? "")))
    .sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0))
    .map((t) => ({
      id: t.id,
      subjectId: String(t.subject_id ?? ""),
      title: String(t.title ?? ""),
      description: String(t.description ?? ""),
      displayOrder: Number(t.display_order ?? 0),
      masteryThreshold: Number(t.mastery_threshold ?? 90),
      permanentlyUnlocked: unlockedTopicIds.has(t.id) || Number(t.display_order ?? 0) === 1,
      updatedAt: String(t.updated_at ?? t.created_at ?? ""),
    }));

  const topicMap = new Map(topics.map((t) => [t.id, t]));

  const practiceSets = mapSnapDocs(practiceSetsSnap.docs).filter((ps) =>
    subjectMap.has(String(ps.subject_id ?? ""))
  );

  const curriculumSets = mapSnapDocs(curriculumSetsSnap.docs).filter((qs) => {
    if (qs.is_archived) return false;
    const topic = topicMap.get(String(qs.topic_id ?? ""));
    if (!topic) return false;
    return resolveOfflinePolicy(qs.offline_policy, "curriculum") !== "disabled";
  });

  // Count published questions per set efficiently using select()
  const practiceCountMap = new Map<string, number>();
  for (const chunk of chunkArray(practiceSets.map((s) => s.id), 30)) {
    const qSnap = await db
      .collection("practice_questions")
      .where("practice_question_set_id", "in", chunk)
      .get();
    for (const doc of qSnap.docs) {
      const sid = String(doc.data().practice_question_set_id ?? "");
      practiceCountMap.set(sid, (practiceCountMap.get(sid) ?? 0) + 1);
    }
  }

  const curriculumCountMap = new Map<string, number>();
  for (const chunk of chunkArray(curriculumSets.map((s) => s.id), 30)) {
    const qSnap = await db
      .collection("questions")
      .where("question_set_id", "in", chunk)
      .where("status", "==", "published")
      .get();
    for (const doc of qSnap.docs) {
      const sid = String(doc.data().question_set_id ?? "");
      curriculumCountMap.set(sid, (curriculumCountMap.get(sid) ?? 0) + 1);
    }
  }

  const questionSets: SyncManifestSetItem[] = [];

  for (const ps of practiceSets) {
    const subjectId = String(ps.subject_id ?? "");
    const subject = subjectMap.get(subjectId);
    if (!subject) continue;
    const topicId = (ps.topic_id as string | null) ?? null;
    const topic = topicId ? topicMap.get(topicId) : undefined;
    const qCount = practiceCountMap.get(ps.id) ?? 0;
    const version = Number(ps.version ?? 1);
    const updatedAt = String(ps.updated_at ?? ps.created_at ?? "");
    const checksum =
      (ps.content_checksum as string | undefined) ||
      computeSyncChecksum([ps.id, "practice", version, qCount, updatedAt]);

    questionSets.push({
      id: ps.id,
      kind: "practice",
      subjectId,
      subjectTitle: subject.title,
      topicId,
      topicTitle: topic?.title ?? null,
      title: String(ps.title ?? "Practice Set"),
      description: String(ps.description ?? ""),
      version,
      contentChecksum: checksum,
      questionCount: qCount,
      estimatedBytes: Math.max(512, qCount * 750),
      offlinePolicy: resolveOfflinePolicy(ps.offline_policy, "practice"),
      updatedAt,
      isWithdrawn: Boolean(ps.is_withdrawn),
    });
  }

  for (const qs of curriculumSets) {
    const topicId = String(qs.topic_id ?? "");
    const topic = topicMap.get(topicId);
    const subject = topic ? subjectMap.get(topic.subjectId) : undefined;
    if (!topic || !subject) continue;
    const qCount = curriculumCountMap.get(qs.id) ?? 0;
    const version = Number(qs.version ?? 1);
    const updatedAt = String(qs.updated_at ?? qs.created_at ?? "");
    const checksum =
      (qs.content_checksum as string | undefined) ||
      computeSyncChecksum([qs.id, "curriculum", version, qCount, updatedAt]);

    questionSets.push({
      id: qs.id,
      kind: "curriculum",
      subjectId: subject.id,
      subjectTitle: subject.title,
      topicId: topic.id,
      topicTitle: topic.title,
      title: String(qs.title ?? "Question Set"),
      description: String(qs.description ?? ""),
      version,
      contentChecksum: checksum,
      questionCount: qCount,
      estimatedBytes: Math.max(512, qCount * 750),
      offlinePolicy: resolveOfflinePolicy(qs.offline_policy, "curriculum"),
      updatedAt,
      isWithdrawn: Boolean(qs.is_withdrawn),
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    subjects,
    topics,
    questionSets,
  };
}

function sha256HexServer(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

async function attachOfflineAnswerDigests(
  questions: SanitizedQuestionDTO[],
  kind: QuestionSetKind,
  setId: string
): Promise<SanitizedQuestionDTO[]> {
  if (questions.length === 0) return questions;
  const db = getAdminDb();
  const qIds = questions.map((q) => q.id);
  const collectionName = kind === "practice" ? "practice_accepted_answers" : "accepted_answers";
  const fkField = kind === "practice" ? "practice_question_id" : "question_id";

  const recordsByQ = new Map<string, AcceptedAnswerRecord[]>();
  for (const chunk of chunkArray(qIds, 30)) {
    const snap = await db.collection(collectionName).where(fkField, "in", chunk).get();
    for (const d of snap.docs) {
      const qid = String(d.data()[fkField] ?? "");
      const list = recordsByQ.get(qid) ?? [];
      list.push(mapAcceptedAnswerDoc(d.id, d.data()));
      recordsByQ.set(qid, list);
    }
  }

  return questions.map((q) => {
    const records = recordsByQ.get(q.id) ?? [];
    if (records.length === 0) return q;
    const salt = `${setId}:${q.id}`;
    const digests: string[] = [];
    let caseSensitive = false;

    for (const rec of records) {
      if (rec.case_sensitive) caseSensitive = true;
      if (rec.correct_option_id) {
        digests.push(sha256HexServer(`${salt}:${rec.correct_option_id}`));
      }
      if (rec.answer_text) {
        const collapsed = rec.answer_text.normalize("NFC").trim().replace(/\s+/g, " ");
        const norm = rec.case_sensitive ? collapsed : collapsed.toLowerCase();
        digests.push(sha256HexServer(`${salt}:${norm}`));
      }
      if (rec.numeric_value !== null && rec.numeric_value !== undefined) {
        digests.push(sha256HexServer(`${salt}:${String(rec.numeric_value).trim()}`));
      }
    }

    if (digests.length === 0) return q;
    return {
      ...q,
      offline_check: {
        salt,
        digests,
        ...(caseSensitive ? { case_sensitive: true } : {}),
      },
    };
  });
}

export async function getSyncSetChunk(params: {
  kind: QuestionSetKind;
  setId: string;
  cursor: number;
  limit: number;
}): Promise<{
  setId: string;
  kind: QuestionSetKind;
  subjectId: string;
  topicId: string | null;
  version: number;
  contentChecksum: string;
  offlinePolicy: OfflineAvailabilityPolicy;
  isWithdrawn: boolean;
  totalQuestions: number;
  nextCursor: number | null;
  questions: SanitizedQuestionDTO[];
}> {
  const db = getAdminDb();
  const { kind, setId, cursor, limit } = params;

  if (kind === "practice") {
    const setSnap = await db.collection("practice_question_sets").doc(setId).get();
    if (!setSnap.exists || !setSnap.data()?.is_published) {
      throw Errors.notFound("Practice question set not found", "NOT_FOUND");
    }
    const setData = setSnap.data()!;
    const offlinePolicy = resolveOfflinePolicy(setData.offline_policy, "practice");
    if (offlinePolicy === "disabled") {
      throw Errors.forbidden("Offline download is disabled for this question set.");
    }

    const qSnaps = await db
      .collection("practice_questions")
      .where("practice_question_set_id", "==", setId)
      .get();

    const orderedIds = qSnaps.docs
      .sort((a, b) =>
        String(a.data().created_at ?? "").localeCompare(String(b.data().created_at ?? ""))
      )
      .map((d) => d.id);

    const slice = orderedIds.slice(cursor, cursor + limit);
    const rawQuestions = await fetchSanitizedPracticeQuestions(slice);
    const questions =
      offlinePolicy === "practice_only"
        ? await attachOfflineAnswerDigests(rawQuestions, "practice", setId)
        : rawQuestions;
    const version = Number(setData.version ?? 1);
    const updatedAt = String(setData.updated_at ?? setData.created_at ?? "");
    const contentChecksum =
      (setData.content_checksum as string | undefined) ||
      computeSyncChecksum([setId, "practice", version, orderedIds.length, updatedAt]);

    return {
      setId,
      kind,
      subjectId: String(setData.subject_id ?? ""),
      topicId: (setData.topic_id as string | null) ?? null,
      version,
      contentChecksum,
      offlinePolicy,
      isWithdrawn: Boolean(setData.is_withdrawn),
      totalQuestions: orderedIds.length,
      nextCursor: cursor + slice.length < orderedIds.length ? cursor + slice.length : null,
      questions,
    };
  }

  // Curriculum question_set
  const setSnap = await db.collection("question_sets").doc(setId).get();
  if (!setSnap.exists || !setSnap.data()?.is_published || setSnap.data()?.is_archived) {
    throw Errors.notFound("Question set not found", "NOT_FOUND");
  }
  const setData = setSnap.data()!;
  const offlinePolicy = resolveOfflinePolicy(setData.offline_policy, "curriculum");
  if (offlinePolicy === "disabled") {
    throw Errors.forbidden("Offline download is disabled for this question set.");
  }

  const topicId = String(setData.topic_id ?? "");
  const topicSnap = await db.collection("topics").doc(topicId).get();
  if (!topicSnap.exists || !topicSnap.data()?.is_published) {
    throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
  }
  const subjectId = String(topicSnap.data()?.subject_id ?? "");

  const qSnaps = await db
    .collection("questions")
    .where("question_set_id", "==", setId)
    .where("status", "==", "published")
    .get();

  const orderedIds = qSnaps.docs
    .sort((a, b) => Number(a.data().display_order ?? 0) - Number(b.data().display_order ?? 0))
    .map((d) => d.id);

  const slice = orderedIds.slice(cursor, cursor + limit);
  const rawQuestions = await fetchSanitizedQuestionsByIds(slice);
  const questions =
    offlinePolicy === "practice_only"
      ? await attachOfflineAnswerDigests(rawQuestions, "curriculum", setId)
      : rawQuestions;
  const version = Number(setData.version ?? 1);
  const updatedAt = String(setData.updated_at ?? setData.created_at ?? "");
  const contentChecksum =
    (setData.content_checksum as string | undefined) ||
    computeSyncChecksum([setId, "curriculum", version, orderedIds.length, updatedAt]);

  return {
    setId,
    kind,
    subjectId,
    topicId,
    version,
    contentChecksum,
    offlinePolicy,
    isWithdrawn: Boolean(setData.is_withdrawn),
    totalQuestions: orderedIds.length,
    nextCursor: cursor + slice.length < orderedIds.length ? cursor + slice.length : null,
    questions,
  };
}

export async function recordSyncAcknowledgment(
  studentId: string,
  items: Array<{
    setId: string;
    kind: QuestionSetKind;
    version: number;
    questionCount: number;
  }>
): Promise<void> {
  if (items.length === 0) return;
  const db = getAdminDb();
  const batch = db.batch();
  const now = new Date().toISOString();

  for (const item of items) {
    const docId = `${studentId}__${item.kind}__${item.setId}`;
    const ref = db.collection("student_sync_acknowledgments").doc(docId);
    batch.set(
      ref,
      {
        student_id: studentId,
        set_id: item.setId,
        kind: item.kind,
        version: item.version,
        question_count: item.questionCount,
        synced_at: now,
      },
      { merge: true }
    );
  }
  await batch.commit();
}

export async function processSyncPracticeCompletion(params: {
  studentId: string;
  operationId: string;
  subjectId: string;
  topicId: string | null;
  startedAt: string;
  completedAt: string;
  answers: Array<{
    questionId: string;
    kind: QuestionSetKind;
    answer: SubmittedAnswerPayload;
  }>;
}): Promise<{
  alreadyProcessed: boolean;
  attemptId: string;
  correctCount: number;
  totalQuestions: number;
  scorePercentage: number;
}> {
  const db = getAdminDb();
  const opDocId = `${params.studentId}__${params.operationId}`;
  const opRef = db.collection("sync_operations").doc(opDocId);

  const existingOp = await opRef.get();
  if (existingOp.exists) {
    const prev = existingOp.data()!;
    return {
      alreadyProcessed: true,
      attemptId: String(prev.attempt_id ?? ""),
      correctCount: Number(prev.correct_count ?? 0),
      totalQuestions: Number(prev.total_questions ?? 0),
      scorePercentage: Number(prev.score_percentage ?? 0),
    };
  }

  // Server-authoritative grading of offline practice answers
  const practiceQIds = params.answers
    .filter((a) => a.kind === "practice")
    .map((a) => a.questionId);
  const curriculumQIds = params.answers
    .filter((a) => a.kind === "curriculum")
    .map((a) => a.questionId);

  const answerKeyMap = new Map<string, AcceptedAnswerRecord[]>();

  for (const chunk of chunkArray(practiceQIds, 30)) {
    const snap = await db
      .collection("practice_accepted_answers")
      .where("practice_question_id", "in", chunk)
      .get();
    for (const d of snap.docs) {
      const qid = String(d.data().practice_question_id ?? "");
      const list = answerKeyMap.get(qid) ?? [];
      list.push(mapAcceptedAnswerDoc(d.id, d.data()));
      answerKeyMap.set(qid, list);
    }
  }

  for (const chunk of chunkArray(curriculumQIds, 30)) {
    const snap = await db
      .collection("accepted_answers")
      .where("question_id", "in", chunk)
      .get();
    for (const d of snap.docs) {
      const qid = String(d.data().question_id ?? "");
      const list = answerKeyMap.get(qid) ?? [];
      list.push(mapAcceptedAnswerDoc(d.id, d.data()));
      answerKeyMap.set(qid, list);
    }
  }

  let correctCount = 0;
  const gradedResponses: Array<{
    questionId: string;
    isCorrect: boolean;
    answer: SubmittedAnswerPayload;
  }> = [];

  for (const entry of params.answers) {
    const keys = answerKeyMap.get(entry.questionId) ?? [];
    let isCorrect = false;
    if (keys.length > 0) {
      isCorrect = verifySubmittedAnswer(entry.answer, keys);
    }
    if (isCorrect) correctCount += 1;
    gradedResponses.push({
      questionId: entry.questionId,
      isCorrect,
      answer: entry.answer,
    });
  }

  const totalQuestions = params.answers.length;
  const incorrectCount = Math.max(0, totalQuestions - correctCount);
  const scorePercentage = calculatePercentage(correctCount, totalQuestions);
  const now = new Date().toISOString();

  const attemptRef = db.collection("practice_attempts").doc();

  await db.runTransaction(async (tx) => {
    const txOpSnap = await tx.get(opRef);
    if (txOpSnap.exists) return;

    tx.set(attemptRef, {
      student_id: params.studentId,
      subject_id: params.subjectId,
      topic_id: params.topicId,
      practice_question_set_id: null,
      status: "completed",
      source: "offline_practice",
      operation_id: params.operationId,
      total_questions: totalQuestions,
      answered_count: totalQuestions,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      score_percentage: scorePercentage,
      started_at: params.startedAt,
      completed_at: params.completedAt,
      active_duration_seconds: Math.max(
        0,
        Math.round(
          (new Date(params.completedAt).getTime() - new Date(params.startedAt).getTime()) / 1000
        )
      ),
      created_at: now,
    });

    for (const gr of gradedResponses) {
      const respRef = db.collection("practice_responses").doc();
      tx.set(respRef, {
        practice_attempt_id: attemptRef.id,
        student_id: params.studentId,
        practice_question_id: gr.questionId,
        submitted_payload: gr.answer,
        is_correct: gr.isCorrect,
        answered_at: params.completedAt,
      });
    }

    tx.set(opRef, {
      student_id: params.studentId,
      operation_id: params.operationId,
      type: "practice_completion",
      attempt_id: attemptRef.id,
      correct_count: correctCount,
      total_questions: totalQuestions,
      score_percentage: scorePercentage,
      processed_at: now,
    });
  });

  return {
    alreadyProcessed: false,
    attemptId: attemptRef.id,
    correctCount,
    totalQuestions,
    scorePercentage,
  };
}
