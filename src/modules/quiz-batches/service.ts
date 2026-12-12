import crypto from "node:crypto";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";
import { getDifficultyTimingsConfig, resolveQuestionTiming } from "@/modules/timing-engine";
import {
  buildSubjectCombinationKey,
  buildSubjectCombinationLabel,
  normalizeSubjectIds,
} from "@/modules/users/subjects";
import type { QuestionDifficulty, QuestionType } from "@/types/domain";
import type {
  CombinationPreviewDTO,
  MonitoringMode,
  QualifyingAttemptPolicy,
  QuizBatchCategory,
  QuizBatchIntegrityPolicy,
  QuizBatchRecord,
  QuizBatchStatus,
  QuizBatchVersionRecord,
  QuizQuestionSnapshotRecord,
  ResultReleasePolicy,
  SubjectAllocationConfig,
} from "./types";

export interface CreateQuizBatchInput {
  title: string;
  description: string;
  instructions: string;
  category: QuizBatchCategory;
  subjectIds: string[];
  subjectAllocations: SubjectAllocationConfig[];
  durationSeconds: number;
  opensAt: string;
  closesAt: string;
  maxAttempts: number;
  isCompulsory: boolean;
  resultReleasePolicy: ResultReleasePolicy;
  allowAnswerReview: boolean;
  contributesToRanking: boolean;
  unlocksTopics: boolean;
  qualifyingThreshold: number;
  qualifyingAttemptPolicy: QualifyingAttemptPolicy;
  monitoringMode: MonitoringMode;
  integrityPolicy: QuizBatchIntegrityPolicy;
}

function validateScheduleWindow(opensAt: string, closesAt: string) {
  const openMs = Date.parse(opensAt);
  const closeMs = Date.parse(closesAt);
  if (!Number.isFinite(openMs) || !Number.isFinite(closeMs)) {
    throw Errors.validation("Opening and closing timestamps must be valid ISO dates.");
  }
  if (closeMs <= openMs) {
    throw Errors.validation("Closing date/time must be strictly after opening date/time.");
  }
}

function validateAllocations(
  subjectIds: readonly string[],
  allocations: readonly SubjectAllocationConfig[]
) {
  const normalizedSubjects = normalizeSubjectIds(subjectIds);
  if (normalizedSubjects.length === 0) {
    throw Errors.validation("Select at least one subject for the quiz batch.");
  }

  const allocBySubject = new Map<string, SubjectAllocationConfig>();
  for (const alloc of allocations) {
    if (!normalizedSubjects.includes(alloc.subjectId)) {
      throw Errors.validation(`Allocation references unselected subject "${alloc.subjectId}".`);
    }
    if (alloc.questionCount < 1 || alloc.questionCount > 200) {
      throw Errors.validation("Questions per subject must be between 1 and 200.");
    }
    if (alloc.marksPerQuestion <= 0) {
      throw Errors.validation("Marks per question must be positive.");
    }
    if (alloc.selectionMode === "manual") {
      const manualCount = alloc.manualQuestionIds?.length ?? 0;
      if (manualCount < alloc.questionCount) {
        throw Errors.validation(
          `Manual selection for subject "${alloc.subjectId}" requires at least ${alloc.questionCount} selected questions.`
        );
      }
    }
    allocBySubject.set(alloc.subjectId, alloc);
  }

  for (const sid of normalizedSubjects) {
    if (!allocBySubject.has(sid)) {
      throw Errors.validation(`Missing question allocation for subject "${sid}".`);
    }
  }
}

export async function createQuizBatch(
  input: CreateQuizBatchInput,
  adminId: string
): Promise<QuizBatchRecord> {
  validateScheduleWindow(input.opensAt, input.closesAt);
  validateAllocations(input.subjectIds, input.subjectAllocations);

  const db = getAdminDb();
  const normalizedSubjectIds = normalizeSubjectIds(input.subjectIds);
  const subjectDocs = await fetchDocsByIds(db.collection("subjects"), normalizedSubjectIds);
  for (const sid of normalizedSubjectIds) {
    const doc = subjectDocs.get(sid);
    if (!doc || doc.is_archived === true) {
      throw Errors.validation(`Subject "${sid}" does not exist or is archived.`);
    }
  }

  const now = new Date().toISOString();
  const ref = db.collection("quiz_batches").doc();
  const record: QuizBatchRecord = {
    id: ref.id,
    title: input.title.trim(),
    description: input.description.trim(),
    instructions: input.instructions.trim(),
    category: input.category,
    status: "DRAFT",
    subject_ids: normalizedSubjectIds,
    subject_allocations: input.subjectAllocations,
    duration_seconds: input.durationSeconds,
    opens_at: input.opensAt,
    closes_at: input.closesAt,
    max_attempts: input.maxAttempts,
    is_compulsory: input.isCompulsory,
    result_release_policy: input.resultReleasePolicy,
    allow_answer_review: input.allowAnswerReview,
    contributes_to_ranking: input.contributesToRanking,
    unlocks_topics: input.unlocksTopics,
    qualifying_threshold: input.qualifyingThreshold,
    qualifying_attempt_policy: input.qualifyingAttemptPolicy,
    monitoring_mode: input.monitoringMode,
    integrity_policy: input.integrityPolicy,
    created_by: adminId,
    published_at: null,
    published_version_count: 0,
    eligible_student_count: 0,
    created_at: now,
    updated_at: now,
  };

  await ref.set(record);
  return record;
}

export async function updateQuizBatchDraft(
  batchId: string,
  input: Partial<CreateQuizBatchInput>,
  adminId: string
): Promise<QuizBatchRecord> {
  const db = getAdminDb();
  const ref = db.collection("quiz_batches").doc(batchId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw Errors.notFound("Quiz batch not found.");
  }

  const current = snap.data() as QuizBatchRecord;
  if (current.status !== "DRAFT") {
    throw Errors.conflict(
      `Only DRAFT quiz batches can be edited directly. Current status: ${current.status}.`
    );
  }

  const nextSubjectIds = input.subjectIds
    ? normalizeSubjectIds(input.subjectIds)
    : current.subject_ids;
  const nextAllocations = input.subjectAllocations ?? current.subject_allocations;
  const nextOpensAt = input.opensAt ?? current.opens_at;
  const nextClosesAt = input.closesAt ?? current.closes_at;

  validateScheduleWindow(nextOpensAt, nextClosesAt);
  validateAllocations(nextSubjectIds, nextAllocations);

  const now = new Date().toISOString();
  const updated: QuizBatchRecord = {
    ...current,
    id: batchId,
    title: input.title !== undefined ? input.title.trim() : current.title,
    description: input.description !== undefined ? input.description.trim() : current.description,
    instructions:
      input.instructions !== undefined ? input.instructions.trim() : current.instructions,
    category: input.category ?? current.category,
    subject_ids: nextSubjectIds,
    subject_allocations: nextAllocations,
    duration_seconds: input.durationSeconds ?? current.duration_seconds,
    opens_at: nextOpensAt,
    closes_at: nextClosesAt,
    max_attempts: input.maxAttempts ?? current.max_attempts,
    is_compulsory: input.isCompulsory ?? current.is_compulsory,
    result_release_policy: input.resultReleasePolicy ?? current.result_release_policy,
    allow_answer_review: input.allowAnswerReview ?? current.allow_answer_review,
    contributes_to_ranking: input.contributesToRanking ?? current.contributes_to_ranking,
    unlocks_topics: input.unlocksTopics ?? current.unlocks_topics,
    qualifying_threshold: input.qualifyingThreshold ?? current.qualifying_threshold,
    qualifying_attempt_policy: input.qualifyingAttemptPolicy ?? current.qualifying_attempt_policy,
    monitoring_mode: input.monitoringMode ?? current.monitoring_mode,
    integrity_policy: input.integrityPolicy ?? current.integrity_policy,
    updated_at: now,
  };

  await ref.set(updated);
  await db.collection("admin_audit_logs").add({
    admin_id: adminId,
    action: "QUIZ_BATCH_DRAFT_UPDATED",
    target_id: batchId,
    created_at: now,
  });

  return updated;
}

export async function listQuizBatches(statusFilter?: QuizBatchStatus): Promise<QuizBatchRecord[]> {
  const db = getAdminDb();
  const snap = statusFilter
    ? await db.collection("quiz_batches").where("status", "==", statusFilter).get()
    : await db.collection("quiz_batches").get();

  return snap.docs
    .map((d) => ({ ...(d.data() as QuizBatchRecord), id: d.id }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export async function getQuizBatchDetail(batchId: string): Promise<{
  batch: QuizBatchRecord;
  versions: QuizBatchVersionRecord[];
}> {
  const db = getAdminDb();
  const [batchSnap, versionsSnap] = await Promise.all([
    db.collection("quiz_batches").doc(batchId).get(),
    db.collection("quiz_batch_versions").where("batch_id", "==", batchId).get(),
  ]);

  if (!batchSnap.exists) {
    throw Errors.notFound("Quiz batch not found.");
  }

  return {
    batch: { ...(batchSnap.data() as QuizBatchRecord), id: batchSnap.id },
    versions: versionsSnap.docs.map((d) => ({
      ...(d.data() as QuizBatchVersionRecord),
      id: d.id,
    })),
  };
}

interface RawQuestionCandidate {
  id: string;
  subject_id: string;
  question_type: QuestionType;
  prompt_markdown: string;
  difficulty: QuestionDifficulty;
  marks: number;
  time_override_seconds: number | null;
  status: string;
  essay_config: QuizQuestionSnapshotRecord["essay_config"];
  requires_unit: boolean;
  max_length: number | null;
  image_ids: string[];
}

async function loadPublishedQuestionsForSubjects(
  subjectIds: readonly string[]
): Promise<Map<string, RawQuestionCandidate[]>> {
  const db = getAdminDb();
  const result = new Map<string, RawQuestionCandidate[]>();
  for (const sid of subjectIds) result.set(sid, []);

  // Load questions directly tagged with subject_id OR via topics->question_sets
  const [questionsSnap, topicsSnap, setsSnap] = await Promise.all([
    db.collection("questions").where("status", "==", "published").get(),
    db.collection("topics").get(),
    db.collection("question_sets").get(),
  ]);

  const topicSubjectMap = new Map<string, string>();
  for (const t of topicsSnap.docs) {
    const sid = t.data().subject_id;
    if (typeof sid === "string") topicSubjectMap.set(t.id, sid);
  }

  const setSubjectMap = new Map<string, string>();
  for (const qs of setsSnap.docs) {
    const tid = qs.data().topic_id;
    if (typeof tid === "string" && topicSubjectMap.has(tid)) {
      setSubjectMap.set(qs.id, topicSubjectMap.get(tid)!);
    }
  }

  for (const doc of questionsSnap.docs) {
    const data = doc.data();
    const directSid = typeof data.subject_id === "string" ? data.subject_id : null;
    const setSid =
      typeof data.question_set_id === "string"
        ? (setSubjectMap.get(data.question_set_id) ?? null)
        : null;
    const effectiveSid = directSid ?? setSid;

    if (!effectiveSid || !result.has(effectiveSid)) continue;

    result.get(effectiveSid)!.push({
      id: doc.id,
      subject_id: effectiveSid,
      question_type: (data.question_type as QuestionType) ?? "mcq",
      prompt_markdown: String(data.prompt_markdown ?? ""),
      difficulty: (data.difficulty as QuestionDifficulty) ?? "medium",
      marks: Number(data.marks ?? 1),
      time_override_seconds:
        typeof data.time_override_seconds === "number" ? data.time_override_seconds : null,
      status: String(data.status ?? "published"),
      essay_config: (data.essay_config as QuizQuestionSnapshotRecord["essay_config"]) ?? null,
      requires_unit: Boolean(data.requires_unit),
      max_length: typeof data.max_length === "number" ? data.max_length : null,
      image_ids: Array.isArray(data.image_ids)
        ? data.image_ids.filter((x): x is string => typeof x === "string")
        : [],
    });
  }

  return result;
}

function selectQuestionsForAllocation(
  pool: readonly RawQuestionCandidate[],
  alloc: SubjectAllocationConfig
): { selected: RawQuestionCandidate[]; issues: string[] } {
  const issues: string[] = [];
  const poolById = new Map(pool.map((q) => [q.id, q]));

  if (alloc.selectionMode === "manual") {
    const chosen: RawQuestionCandidate[] = [];
    for (const qid of alloc.manualQuestionIds ?? []) {
      const found = poolById.get(qid);
      if (!found) {
        issues.push(`Selected question "${qid}" is not published or not in subject.`);
      } else {
        chosen.push(found);
      }
    }
    if (chosen.length < alloc.questionCount) {
      issues.push(
        `Manual selection only has ${chosen.length}/${alloc.questionCount} valid published questions.`
      );
    }
    return { selected: chosen.slice(0, alloc.questionCount), issues };
  }

  if (pool.length < alloc.questionCount) {
    issues.push(
      `Insufficient published questions: need ${alloc.questionCount}, found ${pool.length}.`
    );
    return { selected: [...pool], issues };
  }

  // Deterministic-yet-varied selection respecting optional difficulty/type quotas
  const remaining = [...pool];
  const chosen: RawQuestionCandidate[] = [];
  const chosenIds = new Set<string>();

  if (alloc.difficultyDistribution) {
    for (const [diff, count] of Object.entries(alloc.difficultyDistribution)) {
      const target = Number(count ?? 0);
      if (target <= 0) continue;
      let taken = 0;
      for (const q of remaining) {
        if (taken >= target || chosen.length >= alloc.questionCount) break;
        if (!chosenIds.has(q.id) && q.difficulty === diff) {
          chosen.push(q);
          chosenIds.add(q.id);
          taken++;
        }
      }
      if (taken < target) {
        issues.push(`Only ${taken}/${target} "${diff}" questions available.`);
      }
    }
  }

  for (const q of remaining) {
    if (chosen.length >= alloc.questionCount) break;
    if (!chosenIds.has(q.id)) {
      chosen.push(q);
      chosenIds.add(q.id);
    }
  }

  return { selected: chosen, issues };
}

interface EligibleStudentGroup {
  combinationKey: string;
  combinationLabel: string;
  subjectIds: string[];
  subjectTitles: string[];
  studentIds: string[];
}

async function computeEligibleCombinationGroups(
  batch: QuizBatchRecord
): Promise<{
  groups: EligibleStudentGroup[];
  subjectTitleMap: Map<string, string>;
}> {
  const db = getAdminDb();
  const [studentsSnap, subjectDocs] = await Promise.all([
    db
      .collection("profiles")
      .where("role", "==", "student")
      .where("is_active", "==", true)
      .get(),
    fetchDocsByIds(db.collection("subjects"), batch.subject_ids),
  ]);

  const subjectTitleMap = new Map<string, string>();
  for (const sid of batch.subject_ids) {
    subjectTitleMap.set(sid, String(subjectDocs.get(sid)?.title ?? sid));
  }

  const batchSet = new Set(batch.subject_ids);
  const groupMap = new Map<string, EligibleStudentGroup>();

  for (const doc of studentsSnap.docs) {
    const data = doc.data();
    const rawIds = Array.isArray(data.registered_subject_ids)
      ? data.registered_subject_ids.filter((id): id is string => typeof id === "string")
      : [];
    const matching = normalizeSubjectIds(rawIds.filter((id) => batchSet.has(id)));
    if (matching.length === 0) continue;

    const combinationKey = buildSubjectCombinationKey(matching);
    let group = groupMap.get(combinationKey);
    if (!group) {
      group = {
        combinationKey,
        combinationLabel: buildSubjectCombinationLabel(matching, subjectTitleMap),
        subjectIds: matching,
        subjectTitles: matching.map((sid) => subjectTitleMap.get(sid) ?? sid),
        studentIds: [],
      };
      groupMap.set(combinationKey, group);
    }
    group.studentIds.push(doc.id);
  }

  const groups = Array.from(groupMap.values()).sort((a, b) =>
    a.combinationLabel.localeCompare(b.combinationLabel)
  );
  return { groups, subjectTitleMap };
}

export async function previewBatchCombinations(batchId: string): Promise<{
  batchId: string;
  combinations: CombinationPreviewDTO[];
  totalEligibleStudents: number;
}> {
  const db = getAdminDb();
  const batchSnap = await db.collection("quiz_batches").doc(batchId).get();
  if (!batchSnap.exists) {
    throw Errors.notFound("Quiz batch not found.");
  }
  const batch = { ...(batchSnap.data() as QuizBatchRecord), id: batchSnap.id };

  const [{ groups, subjectTitleMap }, poolBySubject, timingsConfig] = await Promise.all([
    computeEligibleCombinationGroups(batch),
    loadPublishedQuestionsForSubjects(batch.subject_ids),
    getDifficultyTimingsConfig(),
  ]);

  const allocMap = new Map(batch.subject_allocations.map((a) => [a.subjectId, a]));

  const combinations: CombinationPreviewDTO[] = groups.map((group) => {
    const issues: string[] = [];
    let totalQuestions = 0;
    let totalMarks = 0;

    for (const sid of group.subjectIds) {
      const alloc = allocMap.get(sid);
      if (!alloc) {
        issues.push(`No allocation configured for ${subjectTitleMap.get(sid) ?? sid}.`);
        continue;
      }
      const pool = poolBySubject.get(sid) ?? [];
      const res = selectQuestionsForAllocation(pool, alloc);
      for (const issue of res.issues) {
        issues.push(`${subjectTitleMap.get(sid) ?? sid}: ${issue}`);
      }
      totalQuestions += alloc.questionCount;
      totalMarks += alloc.questionCount * alloc.marksPerQuestion;
    }

    return {
      combinationKey: group.combinationKey,
      combinationLabel: group.combinationLabel,
      subjectIds: group.subjectIds,
      subjectTitles: group.subjectTitles,
      studentCount: group.studentIds.length,
      totalQuestions,
      totalMarks,
      validationIssues: issues,
      isValid: issues.length === 0 && totalQuestions > 0,
    };
  });

  return {
    batchId,
    combinations,
    totalEligibleStudents: groups.reduce((sum, g) => sum + g.studentIds.length, 0),
  };
}

export async function publishQuizBatch(
  batchId: string,
  adminId: string
): Promise<{
  batch: QuizBatchRecord;
  versions: QuizBatchVersionRecord[];
}> {
  const db = getAdminDb();
  const batchRef = db.collection("quiz_batches").doc(batchId);
  const batchSnap = await batchRef.get();
  if (!batchSnap.exists) {
    throw Errors.notFound("Quiz batch not found.");
  }

  const batch = { ...(batchSnap.data() as QuizBatchRecord), id: batchSnap.id };
  if (batch.status !== "DRAFT") {
    throw Errors.conflict(`Only DRAFT batches can be published. Current status: ${batch.status}.`);
  }

  const [{ groups, subjectTitleMap }, poolBySubject, timingsConfig] = await Promise.all([
    computeEligibleCombinationGroups(batch),
    loadPublishedQuestionsForSubjects(batch.subject_ids),
    getDifficultyTimingsConfig(),
  ]);

  if (groups.length === 0) {
    throw Errors.validation(
      "No active students have registered subject combinations matching this quiz batch."
    );
  }

  const allocMap = new Map(batch.subject_allocations.map((a) => [a.subjectId, a]));

  // Select and freeze question set per subject ONCE for this publication
  const selectedBySubject = new Map<string, RawQuestionCandidate[]>();
  const allValidationIssues: string[] = [];

  for (const sid of batch.subject_ids) {
    const alloc = allocMap.get(sid);
    if (!alloc) {
      allValidationIssues.push(`Missing allocation for subject "${sid}".`);
      continue;
    }
    const pool = poolBySubject.get(sid) ?? [];
    const { selected, issues } = selectQuestionsForAllocation(pool, alloc);
    if (issues.length > 0) {
      const title = subjectTitleMap.get(sid) ?? sid;
      allValidationIssues.push(...issues.map((i) => `${title}: ${i}`));
    }
    selectedBySubject.set(sid, selected);
  }

  if (allValidationIssues.length > 0) {
    throw Errors.validation(`Cannot publish quiz batch: ${allValidationIssues.join(" | ")}`);
  }

  // Load options and accepted_answers for all selected questions
  const allSelectedIds = Array.from(
    new Set(
      Array.from(selectedBySubject.values())
        .flat()
        .map((q) => q.id)
    )
  );

  const optionsByQuestion = new Map<string, QuizQuestionSnapshotRecord["options"]>();
  const answersByQuestion = new Map<string, Array<Record<string, unknown>>>();

  // Fetch in chunks of 10 for Firestore `in` query compatibility
  for (let i = 0; i < allSelectedIds.length; i += 10) {
    const chunk = allSelectedIds.slice(i, i + 10);
    const [optSnap, ansSnap] = await Promise.all([
      db.collection("question_options").where("question_id", "in", chunk).get(),
      db.collection("accepted_answers").where("question_id", "in", chunk).get(),
    ]);

    const correctOptionIds = new Set<string>();
    for (const aDoc of ansSnap.docs) {
      const aData = aDoc.data();
      const qid = String(aData.question_id ?? "");
      if (!answersByQuestion.has(qid)) answersByQuestion.set(qid, []);
      answersByQuestion.get(qid)!.push({ id: aDoc.id, ...aData });
      if (typeof aData.correct_option_id === "string") {
        correctOptionIds.add(aData.correct_option_id);
      }
    }

    for (const oDoc of optSnap.docs) {
      const oData = oDoc.data();
      const qid = String(oData.question_id ?? "");
      if (!optionsByQuestion.has(qid)) optionsByQuestion.set(qid, []);
      optionsByQuestion.get(qid)!.push({
        id: oDoc.id,
        option_label: String(oData.option_label ?? ""),
        option_text: String(oData.option_text ?? ""),
        display_order: Number(oData.display_order ?? 1),
        is_correct: correctOptionIds.has(oDoc.id),
      });
    }
  }

  for (const opts of optionsByQuestion.values()) {
    opts.sort((a, b) => a.display_order - b.display_order);
  }

  const now = new Date().toISOString();
  const opensMs = Date.parse(batch.opens_at);
  const nextStatus: QuizBatchStatus = opensMs > Date.now() ? "SCHEDULED" : "AVAILABLE";

  const createdVersions: QuizBatchVersionRecord[] = [];
  const writeOps: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown> }> = [];

  for (const group of groups) {
    const versionId = crypto.randomUUID();
    const versionRef = db.collection("quiz_batch_versions").doc(versionId);
    const snapshotIds: string[] = [];
    let totalMarks = 0;
    let displayOrder = 1;

    for (const sid of group.subjectIds) {
      const alloc = allocMap.get(sid)!;
      const questions = selectedBySubject.get(sid) ?? [];
      for (const q of questions) {
        const snapId = crypto.randomUUID();
        snapshotIds.push(snapId);
        const marks = alloc.marksPerQuestion;
        totalMarks += marks;

        const snapshotDoc: QuizQuestionSnapshotRecord = {
          id: snapId,
          batch_id: batchId,
          version_id: versionId,
          source_question_id: q.id,
          subject_id: sid,
          question_type: q.question_type,
          prompt_markdown: q.prompt_markdown,
          difficulty: q.difficulty,
          marks,
          allocated_seconds: resolveQuestionTiming({
            difficulty: q.difficulty,
            timeOverrideSeconds: q.time_override_seconds,
            timingsConfig,
          }).effectiveDurationSeconds,
          display_order: displayOrder++,
          options: optionsByQuestion.get(q.id) ?? [],
          accepted_answers: answersByQuestion.get(q.id) ?? [],
          essay_config: q.essay_config,
          requires_unit: q.requires_unit,
          max_length: q.max_length,
          image_ids: q.image_ids,
          frozen_at: now,
        };

        writeOps.push({
          ref: db.collection("quiz_question_snapshots").doc(snapId),
          data: snapshotDoc as unknown as Record<string, unknown>,
        });
      }
    }

    const versionDoc: QuizBatchVersionRecord = {
      id: versionId,
      batch_id: batchId,
      combination_key: group.combinationKey,
      combination_label: group.combinationLabel,
      subject_ids: group.subjectIds,
      subject_titles: group.subjectTitles,
      question_snapshot_ids: snapshotIds,
      total_questions: snapshotIds.length,
      total_marks: totalMarks,
      eligible_student_count: group.studentIds.length,
      frozen_at: now,
    };

    createdVersions.push(versionDoc);
    writeOps.push({
      ref: versionRef,
      data: versionDoc as unknown as Record<string, unknown>,
    });

    for (const studentId of group.studentIds) {
      const eligRef = db
        .collection("quiz_eligible_students")
        .doc(`${batchId}__${studentId}`);
      writeOps.push({
        ref: eligRef,
        data: {
          id: `${batchId}__${studentId}`,
          batch_id: batchId,
          version_id: versionId,
          combination_key: group.combinationKey,
          student_id: studentId,
          attempts_used: 0,
          retake_granted: false,
          latest_attempt_id: null,
          latest_status: "NOT_STARTED",
          created_at: now,
          updated_at: now,
        },
      });
    }
  }

  const totalEligible = groups.reduce((sum, g) => sum + g.studentIds.length, 0);
  const updatedBatch: QuizBatchRecord = {
    ...batch,
    status: nextStatus,
    published_at: now,
    published_version_count: createdVersions.length,
    eligible_student_count: totalEligible,
    updated_at: now,
  };

  writeOps.push({
    ref: batchRef,
    data: updatedBatch as unknown as Record<string, unknown>,
  });

  // Commit in Firestore write batches of max 450 operations
  for (let i = 0; i < writeOps.length; i += 450) {
    const chunk = writeOps.slice(i, i + 450);
    const wb = db.batch();
    for (const op of chunk) {
      wb.set(op.ref, op.data);
    }
    await wb.commit();
  }

  await db.collection("admin_audit_logs").add({
    admin_id: adminId,
    action: "QUIZ_BATCH_PUBLISHED",
    target_id: batchId,
    versions_created: createdVersions.length,
    eligible_students: totalEligible,
    created_at: now,
  });

  return { batch: updatedBatch, versions: createdVersions };
}

export async function transitionQuizBatchLifecycle(params: {
  batchId: string;
  action: "open" | "close" | "cancel" | "archive";
  adminId: string;
  reason?: string;
}): Promise<QuizBatchRecord> {
  const db = getAdminDb();
  const ref = db.collection("quiz_batches").doc(params.batchId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw Errors.notFound("Quiz batch not found.");
  }

  const batch = { ...(snap.data() as QuizBatchRecord), id: snap.id };
  const targetMap: Record<typeof params.action, QuizBatchStatus> = {
    open: "AVAILABLE",
    close: "CLOSED",
    cancel: "CANCELLED",
    archive: "ARCHIVED",
  };
  const nextStatus = targetMap[params.action];

  if (params.action === "open" && batch.status !== "SCHEDULED" && batch.status !== "CLOSED") {
    throw Errors.conflict(`Cannot open batch from status ${batch.status}.`);
  }
  if (params.action === "cancel" && batch.status === "ARCHIVED") {
    throw Errors.conflict("Archived batches cannot be cancelled.");
  }

  const now = new Date().toISOString();
  await ref.update({ status: nextStatus, updated_at: now });
  await db.collection("admin_audit_logs").add({
    admin_id: params.adminId,
    action: `QUIZ_BATCH_${nextStatus}`,
    target_id: params.batchId,
    reason: params.reason ?? null,
    created_at: now,
  });

  return { ...batch, status: nextStatus, updated_at: now };
}

export async function grantBatchRetake(params: {
  batchId: string;
  studentId: string;
  adminId: string;
  reason: string;
}): Promise<void> {
  const db = getAdminDb();
  const eligRef = db
    .collection("quiz_eligible_students")
    .doc(`${params.batchId}__${params.studentId}`);
  const snap = await eligRef.get();
  if (!snap.exists) {
    throw Errors.notFound("Student eligibility record not found for this batch.");
  }

  const now = new Date().toISOString();
  await eligRef.update({
    retake_granted: true,
    updated_at: now,
  });

  await db.collection("admin_audit_logs").add({
    admin_id: params.adminId,
    action: "QUIZ_BATCH_RETAKE_GRANTED",
    target_id: params.batchId,
    student_id: params.studentId,
    reason: params.reason,
    created_at: now,
  });
}
