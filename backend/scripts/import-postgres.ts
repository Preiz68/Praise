import fs from "node:fs";
import path from "node:path";
import { prisma, disconnectPrisma } from "../src/database/prisma.js";

function readJson<T = Record<string, unknown>>(dir: string, name: string): T[] {
  const filePath = path.join(dir, `${name}.json`);
  if (!fs.existsSync(filePath)) return [];
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T[];
}

function toDate(val: unknown, fallback = new Date()): Date {
  if (typeof val === "string" || typeof val === "number") {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return fallback;
}

function toOptDate(val: unknown): Date | null {
  if (typeof val === "string" || typeof val === "number") {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

async function main() {
  const backupDir = process.argv[2];
  if (!backupDir || !fs.existsSync(backupDir)) {
    console.error("Usage: tsx scripts/import-postgres.ts <path-to-backup-dir>");
    process.exit(1);
  }

  const stats = { imported: 0, orphaned: 0, failed: 0 };

  const runSafe = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
      stats.imported++;
    } catch (err) {
      stats.failed++;
      console.warn(`[WARN] ${label}:`, err instanceof Error ? err.message : err);
    }
  };

  // 1. Users & Profiles
  const profiles = readJson<{ id: string } & Record<string, unknown>>(backupDir, "profiles");
  const validUserIds = new Set<string>();
  console.log(`Importing ${profiles.length} users/profiles...`);
  for (const p of profiles) {
    const email = String(p.email ?? `${p.id}@migrated.local`).toLowerCase();
    const role = p.role === "admin" ? "admin" : "student";
    await runSafe(`user:${p.id}`, async () => {
      await prisma.user.upsert({
        where: { id: p.id },
        update: {
          name: String(p.full_name ?? "Student"),
          email,
          role,
          isActive: p.is_active !== false,
        },
        create: {
          id: p.id,
          name: String(p.full_name ?? "Student"),
          email,
          emailVerified: true,
          role,
          isActive: p.is_active !== false,
          createdAt: toDate(p.created_at),
        },
      });
      await prisma.userProfile.upsert({
        where: { userId: p.id },
        update: {},
        create: {
          userId: p.id,
          registeredSubjectIds: Array.isArray(p.registered_subject_ids)
            ? (p.registered_subject_ids as string[])
            : [],
          subjectCombinationKey:
            typeof p.subject_combination_key === "string" ? p.subject_combination_key : null,
          subjectCombinationLabel:
            typeof p.subject_combination_label === "string" ? p.subject_combination_label : null,
          lastActiveAt: toOptDate(p.last_active_at),
        },
      });
      validUserIds.add(p.id);
    });
  }

  // 2. Platform settings
  const settings = readJson<{ id: string } & Record<string, unknown>>(backupDir, "platform_settings");
  for (const s of settings) {
    await runSafe(`setting:${s.id}`, async () => {
      await prisma.platformSetting.upsert({
        where: { key: s.id },
        update: { value: (s.value ?? {}) as object },
        create: { key: s.id, value: (s.value ?? {}) as object },
      });
    });
  }

  // 3. Subjects, Topics, QuestionSets, ImportBatches
  const subjects = readJson<{ id: string } & Record<string, unknown>>(backupDir, "subjects");
  const validSubjectIds = new Set<string>();
  for (const s of subjects) {
    await runSafe(`subject:${s.id}`, async () => {
      await prisma.subject.upsert({
        where: { id: s.id },
        update: {},
        create: {
          id: s.id,
          title: String(s.title ?? "Subject"),
          slug: String(s.slug ?? s.id),
          subjectCode: typeof s.subject_code === "string" ? s.subject_code : null,
          icon: typeof s.icon === "string" ? s.icon : null,
          description: String(s.description ?? ""),
          displayOrder: Number(s.display_order ?? 1),
          isPublished: Boolean(s.is_published),
          isArchived: Boolean(s.is_archived),
          createdAt: toDate(s.created_at),
        },
      });
      validSubjectIds.add(s.id);
    });
  }

  const topics = readJson<{ id: string } & Record<string, unknown>>(backupDir, "topics");
  const validTopicIds = new Set<string>();
  for (const t of topics) {
    if (!validSubjectIds.has(String(t.subject_id))) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`topic:${t.id}`, async () => {
      await prisma.topic.upsert({
        where: { id: t.id },
        update: {},
        create: {
          id: t.id,
          subjectId: String(t.subject_id),
          title: String(t.title ?? "Topic"),
          description: String(t.description ?? ""),
          displayOrder: Number(t.display_order ?? 1),
          isPublished: Boolean(t.is_published),
          isArchived: Boolean(t.is_archived),
          masteryThreshold: Number(t.mastery_threshold ?? 90),
          createdAt: toDate(t.created_at),
        },
      });
      validTopicIds.add(t.id);
    });
  }

  const qSets = readJson<{ id: string } & Record<string, unknown>>(backupDir, "question_sets");
  const validSetIds = new Set<string>();
  for (const qs of qSets) {
    if (!validTopicIds.has(String(qs.topic_id))) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`qset:${qs.id}`, async () => {
      await prisma.questionSet.upsert({
        where: { id: qs.id },
        update: {},
        create: {
          id: qs.id,
          topicId: String(qs.topic_id),
          title: String(qs.title ?? "Question Set"),
          description: String(qs.description ?? ""),
          isActive: Boolean(qs.is_active),
          isPublished: Boolean(qs.is_published),
          isArchived: Boolean(qs.is_archived),
          isWithdrawn: Boolean(qs.is_withdrawn),
          version: Number(qs.version ?? 1),
          contentChecksum: String(qs.content_checksum ?? ""),
        },
      });
      validSetIds.add(qs.id);
    });
  }

  const importBatches = readJson<{ id: string } & Record<string, unknown>>(backupDir, "import_batches");
  const validBatchIds = new Set<string>();
  for (const ib of importBatches) {
    await runSafe(`import_batch:${ib.id}`, async () => {
      await prisma.importBatch.upsert({
        where: { id: ib.id },
        update: {},
        create: {
          id: ib.id,
          subjectId: typeof ib.subject_id === "string" ? ib.subject_id : null,
          topicId: typeof ib.topic_id === "string" ? ib.topic_id : null,
          questionSetId: typeof ib.question_set_id === "string" ? ib.question_set_id : null,
          adminId: typeof ib.admin_id === "string" ? ib.admin_id : null,
          sourceFormat: String(ib.source_type ?? ib.source_format ?? "csv"),
          totalRows: Number(ib.total_rows ?? ib.total_count ?? 0),
          importedCount: Number(ib.imported_count ?? 0),
          failedCount: Number(ib.failed_count ?? 0),
          status: String(ib.status ?? "completed"),
          summary: ib as object,
          createdAt: toDate(ib.created_at),
        },
      });
      validBatchIds.add(ib.id);
    });
  }

  // 4. Questions, Options, AcceptedAnswers (batched for fast Neon import)
  const questions = readJson<{ id: string } & Record<string, unknown>>(backupDir, "questions");
  const validQuestionIds = new Set<string>();
  const questionRows: Parameters<typeof prisma.question.createMany>[0]["data"] = [];
  for (const q of questions) {
    if (
      !validSetIds.has(String(q.question_set_id)) ||
      !validSubjectIds.has(String(q.subject_id)) ||
      !validTopicIds.has(String(q.topic_id))
    ) {
      stats.orphaned++;
      continue;
    }
    const ibId =
      typeof q.import_batch_id === "string" && validBatchIds.has(q.import_batch_id)
        ? q.import_batch_id
        : null;
    validQuestionIds.add(q.id);
    questionRows.push({
      id: q.id,
      questionSetId: String(q.question_set_id),
      subjectId: String(q.subject_id),
      topicId: String(q.topic_id),
      questionType: (q.question_type as "mcq") ?? "mcq",
      promptMarkdown: String(q.prompt_markdown ?? ""),
      difficulty: (q.difficulty as "medium") ?? "medium",
      marks: Number(q.marks ?? 1),
      displayOrder: Number(q.display_order ?? 1),
      status: (q.status as "published") ?? "draft",
      explanationPrivate:
        typeof q.explanation_private === "string" ? q.explanation_private : null,
      essayConfig: (q.essay_config ?? undefined) as object | undefined,
      importBatchId: ibId,
      createdAt: toDate(q.created_at),
    });
  }
  if (questionRows.length > 0) {
    await runSafe("questions:batch", async () => {
      const res = await prisma.question.createMany({ data: questionRows, skipDuplicates: true });
      stats.imported += res.count;
    });
  }

  const options = readJson<{ id: string } & Record<string, unknown>>(backupDir, "question_options");
  const optionRows: Parameters<typeof prisma.questionOption.createMany>[0]["data"] = [];
  for (const o of options) {
    if (!validQuestionIds.has(String(o.question_id))) {
      stats.orphaned++;
      continue;
    }
    optionRows.push({
      id: o.id,
      questionId: String(o.question_id),
      optionLabel: String(o.option_label ?? "A"),
      optionText: String(o.option_text ?? ""),
      displayOrder: Number(o.display_order ?? 1),
      isCorrect: Boolean(o.is_correct),
    });
  }
  if (optionRows.length > 0) {
    await runSafe("question_options:batch", async () => {
      const res = await prisma.questionOption.createMany({ data: optionRows, skipDuplicates: true });
      stats.imported += res.count;
    });
  }

  const accepted = readJson<{ id: string } & Record<string, unknown>>(backupDir, "accepted_answers");
  const acceptedRows: Parameters<typeof prisma.acceptedAnswer.createMany>[0]["data"] = [];
  for (const a of accepted) {
    if (!validQuestionIds.has(String(a.question_id))) {
      stats.orphaned++;
      continue;
    }
    acceptedRows.push({
      id: a.id,
      questionId: String(a.question_id),
      answerText: typeof a.answer_text === "string" ? a.answer_text : null,
      numericValue:
        a.numeric_value !== undefined && a.numeric_value !== null
          ? String(a.numeric_value)
          : null,
      toleranceType: (a.tolerance_type as "absolute") ?? "absolute",
      toleranceValue: a.numeric_tolerance !== undefined ? Number(a.numeric_tolerance) : null,
      unit: typeof a.expected_unit === "string" ? a.expected_unit : null,
      caseSensitive: Boolean(a.case_sensitive),
      metadata: a as object,
    });
  }
  if (acceptedRows.length > 0) {
    await runSafe("accepted_answers:batch", async () => {
      const res = await prisma.acceptedAnswer.createMany({ data: acceptedRows, skipDuplicates: true });
      stats.imported += res.count;
    });
  }

  // 5. Assessment Attempts, Responses, Progress, Unlocks, Locks, Integrity Events
  const attempts = readJson<{ id: string } & Record<string, unknown>>(backupDir, "assessment_attempts");
  const validAttemptIds = new Set<string>();
  console.log(`Importing ${attempts.length} assessment attempts...`);
  for (const a of attempts) {
    if (
      !validUserIds.has(String(a.student_id)) ||
      !validSubjectIds.has(String(a.subject_id)) ||
      !validTopicIds.has(String(a.topic_id)) ||
      !validSetIds.has(String(a.question_set_id))
    ) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`attempt:${a.id}`, async () => {
      await prisma.assessmentAttempt.upsert({
        where: { id: a.id },
        update: {},
        create: {
          id: a.id,
          studentId: String(a.student_id),
          subjectId: String(a.subject_id),
          topicId: String(a.topic_id),
          questionSetId: String(a.question_set_id),
          attemptKind: (a.attempt_kind as "topic_assessment") ?? "topic_assessment",
          attemptNumber: Number(a.attempt_number ?? 1),
          status: (a.status as "completed") ?? "completed",
          lifecycleState: typeof a.lifecycle_state === "string" ? a.lifecycle_state : null,
          terminalState: typeof a.terminal_state === "string" ? a.terminal_state : null,
          terminationReason:
            typeof a.termination_reason === "string" ? a.termination_reason : null,
          integrityStatus: typeof a.integrity_status === "string" ? a.integrity_status : null,
          totalQuestions: Number(a.total_questions ?? 0),
          totalMarks: Number(a.total_marks ?? 0),
          earnedMarks: Number(a.earned_marks ?? 0),
          answeredCount: Number(a.answered_count ?? 0),
          correctCount: Number(a.correct_count ?? 0),
          incorrectCount: Number(a.incorrect_count ?? 0),
          scorePercentage: Number(a.score_percentage ?? 0),
          isQualified: Boolean(a.is_qualified),
          questionOrder: Array.isArray(a.question_order) ? (a.question_order as string[]) : [],
          optionOrders: (a.option_orders ?? {}) as object,
          startedAt: toDate(a.started_at),
          completedAt: toOptDate(a.completed_at),
          activeDurationSeconds: Number(a.active_duration_seconds ?? 0),
        },
      });
      validAttemptIds.add(a.id);
    });
  }

  const responses = readJson<{ id: string } & Record<string, unknown>>(backupDir, "assessment_responses");
  const responseRows: Parameters<typeof prisma.assessmentResponse.createMany>[0]["data"] = [];
  for (const r of responses) {
    if (!validAttemptIds.has(String(r.attempt_id))) {
      stats.orphaned++;
      continue;
    }
    responseRows.push({
      id: r.id,
      attemptId: String(r.attempt_id),
      studentId: String(r.student_id),
      questionId: String(r.question_id),
      submittedPayload: (r.submitted_answer ?? r.submitted_payload ?? {}) as object,
      isCorrect: Boolean(r.is_correct),
      earnedMarks: Number(r.earned_marks ?? (r.is_correct ? 1 : 0)),
      maxMarks: Number(r.max_marks ?? 1),
      changeCount: Number(r.change_count ?? 0),
      answeredAt: toDate(r.answered_at),
    });
  }
  if (responseRows.length > 0) {
    await runSafe("assessment_responses:batch", async () => {
      const res = await prisma.assessmentResponse.createMany({
        data: responseRows,
        skipDuplicates: true,
      });
      stats.imported += res.count;
    });
  }

  const topicProg = readJson<{ id: string } & Record<string, unknown>>(
    backupDir,
    "student_topic_progress"
  );
  for (const tp of topicProg) {
    if (
      !validUserIds.has(String(tp.student_id)) ||
      !validSubjectIds.has(String(tp.subject_id)) ||
      !validTopicIds.has(String(tp.topic_id))
    ) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`topic_progress:${tp.id}`, async () => {
      await prisma.studentTopicProgress.upsert({
        where: {
          studentId_topicId: {
            studentId: String(tp.student_id),
            topicId: String(tp.topic_id),
          },
        },
        update: {},
        create: {
          id: tp.id,
          studentId: String(tp.student_id),
          subjectId: String(tp.subject_id),
          topicId: String(tp.topic_id),
          latestScore: tp.latest_score !== undefined ? Number(tp.latest_score) : null,
          latestQualified: Boolean(tp.latest_qualified),
          bestScore: tp.best_score !== undefined ? Number(tp.best_score) : null,
          averageScore: tp.average_score !== undefined ? Number(tp.average_score) : null,
          completedAttemptsCount: Number(tp.completed_attempts_count ?? 0),
          totalTimeSeconds: Number(tp.total_time_seconds ?? 0),
        },
      });
    });
  }

  const subjProg = readJson<{ id: string } & Record<string, unknown>>(
    backupDir,
    "student_subject_progress"
  );
  for (const sp of subjProg) {
    if (!validUserIds.has(String(sp.student_id)) || !validSubjectIds.has(String(sp.subject_id))) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`subject_progress:${sp.id}`, async () => {
      await prisma.studentSubjectProgress.upsert({
        where: {
          studentId_subjectId: {
            studentId: String(sp.student_id),
            subjectId: String(sp.subject_id),
          },
        },
        update: {},
        create: {
          id: sp.id,
          studentId: String(sp.student_id),
          subjectId: String(sp.subject_id),
          masteredTopicsCount: Number(sp.mastered_topics_count ?? 0),
          totalTopicsCount: Number(sp.total_topics_count ?? 0),
          averageScore: sp.average_score !== undefined ? Number(sp.average_score) : null,
          totalTimeSeconds: Number(sp.total_time_seconds ?? 0),
        },
      });
    });
  }

  const unlocks = readJson<{ id: string } & Record<string, unknown>>(
    backupDir,
    "permanent_topic_unlocks"
  );
  for (const u of unlocks) {
    if (
      !validUserIds.has(String(u.student_id)) ||
      !validSubjectIds.has(String(u.subject_id)) ||
      !validTopicIds.has(String(u.topic_id))
    ) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`unlock:${u.id}`, async () => {
      await prisma.permanentTopicUnlock.upsert({
        where: {
          studentId_topicId: {
            studentId: String(u.student_id),
            topicId: String(u.topic_id),
          },
        },
        update: {},
        create: {
          id: u.id,
          studentId: String(u.student_id),
          subjectId: String(u.subject_id),
          topicId: String(u.topic_id),
          unlockedByAttemptId:
            typeof u.unlocked_by_attempt_id === "string" ? u.unlocked_by_attempt_id : null,
          unlockSource: String(u.unlock_source ?? "assessment_mastery"),
          unlockedAt: toDate(u.unlocked_at),
        },
      });
    });
  }

  // 6. Activity, Audit Logs, Monitoring, Integrity Events, Competitive Profiles
  const activities = readJson<{ id: string } & Record<string, unknown>>(backupDir, "activity_sessions");
  for (const act of activities) {
    if (!validUserIds.has(String(act.student_id))) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`activity:${act.id}`, async () => {
      await prisma.activitySession.upsert({
        where: { id: act.id },
        update: {},
        create: {
          id: act.id,
          studentId: String(act.student_id),
          activityDate: String(act.activity_date ?? new Date().toISOString().slice(0, 10)),
          activeDurationSeconds: Number(act.active_duration_seconds ?? 0),
          lastHeartbeatAt: toDate(act.last_heartbeat_at),
        },
      });
    });
  }

  const auditLogs = readJson<{ id: string } & Record<string, unknown>>(backupDir, "admin_audit_logs");
  for (const log of auditLogs) {
    if (!validUserIds.has(String(log.admin_id))) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`audit:${log.id}`, async () => {
      await prisma.adminAuditLog.upsert({
        where: { id: log.id },
        update: {},
        create: {
          id: log.id,
          adminId: String(log.admin_id),
          action: String(log.action ?? "ADMIN_ACTION"),
          targetType: String(log.target_type ?? "unknown"),
          targetId: typeof log.target_id === "string" ? log.target_id : null,
          details: (log.details ?? {}) as object,
          createdAt: toDate(log.created_at),
        },
      });
    });
  }

  const monSessions = readJson<{ id: string } & Record<string, unknown>>(
    backupDir,
    "assessment_monitoring_sessions"
  );
  for (const ms of monSessions) {
    const attemptId = String(ms.attempt_id ?? ms.id);
    if (!validAttemptIds.has(attemptId)) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`monitoring:${attemptId}`, async () => {
      await prisma.assessmentMonitoringSession.upsert({
        where: { attemptId },
        update: {},
        create: {
          attemptId,
          studentId: String(ms.student_id ?? ""),
          cameraEnabled: Boolean(ms.camera_enabled),
          microphoneEnabled: Boolean(ms.microphone_enabled),
          permissionState: (ms.permission_state ?? {}) as object,
          startedAt: toDate(ms.started_at),
        },
      });
    });
  }

  const intEvents = readJson<{ id: string } & Record<string, unknown>>(
    backupDir,
    "assessment_integrity_events"
  );
  const eventRows: Parameters<typeof prisma.assessmentIntegrityEvent.createMany>[0]["data"] = [];
  for (const ev of intEvents) {
    if (!validAttemptIds.has(String(ev.attempt_id))) {
      stats.orphaned++;
      continue;
    }
    eventRows.push({
      id: ev.id,
      attemptId: String(ev.attempt_id),
      studentId: String(ev.student_id ?? ""),
      eventType: String(ev.event_type ?? "UNKNOWN"),
      source: String(ev.source ?? "system"),
      confidence: String(ev.confidence ?? "low"),
      durationMs: Number(ev.duration_ms ?? 0),
      details: (ev.details ?? ev.metadata ?? {}) as object,
      dedupeKey: typeof ev.dedupe_key === "string" ? ev.dedupe_key : null,
      occurredAt: toDate(ev.occurred_at ?? ev.timestamp),
    });
  }
  if (eventRows.length > 0) {
    await runSafe("assessment_integrity_events:batch", async () => {
      const res = await prisma.assessmentIntegrityEvent.createMany({
        data: eventRows,
        skipDuplicates: true,
      });
      stats.imported += res.count;
    });
  }

  const compProfiles = readJson<{ id: string } & Record<string, unknown>>(
    backupDir,
    "competitive_profiles"
  );
  for (const cp of compProfiles) {
    const studentId = String(cp.student_id ?? cp.id);
    if (!validUserIds.has(studentId)) {
      stats.orphaned++;
      continue;
    }
    await runSafe(`comp_profile:${studentId}`, async () => {
      await prisma.competitiveProfile.upsert({
        where: { studentId },
        update: {},
        create: {
          studentId,
          globalRating: Number(cp.global_rating ?? 1200),
          globalProvisional: cp.global_provisional !== false,
          totalBattles: Number(cp.total_battles ?? 0),
          wins: Number(cp.wins ?? 0),
          losses: Number(cp.losses ?? 0),
          draws: Number(cp.draws ?? 0),
          currentWinStreak: Number(cp.current_win_streak ?? 0),
          bestWinStreak: Number(cp.best_win_streak ?? 0),
        },
      });
    });
  }

  console.log(
    `\nImport finished: ${stats.imported} imported, ${stats.orphaned} orphaned skipped, ${stats.failed} failed.`
  );
  await disconnectPrisma();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectPrisma();
  process.exit(1);
});
