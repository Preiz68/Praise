import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb: FakeFirestore;

vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => fakeDb,
  SESSION_COOKIE_NAME: "__session",
  SESSION_MAX_AGE_SECONDS: 432000,
}));

import {
  acceptOrJoinBattle,
  adminModerateBattle,
  createBattleChallenge,
  enterMatchmakingQueue,
  finalizeBattleTransaction,
  getBattlePlayState,
  submitBattleAnswer,
} from "@/modules/arena/battle-service";
import { getMutuallyUnlockedBattleTopics } from "@/modules/arena/eligibility-service";
import { getLeaderboard } from "@/modules/arena/leaderboard-service";
import { getCompetitiveProfile, getStudentAcademicStatus } from "@/modules/arena/profile-service";
import {
  startOrResumeTopicAssessment,
  submitAssessmentAnswer,
} from "@/modules/assessment-engine/service";
import { createStructuredQuestion } from "@/modules/question-bank/service";
import { isDomainError } from "@/lib/http/errors";

async function seedArenaEnvironment() {
  const now = new Date().toISOString();

  // Seed 6 active students + 1 admin
  for (let i = 1; i <= 6; i++) {
    await fakeDb.collection("profiles").doc(`stu-${i}`).set({
      full_name: `Scholar ${i}`,
      email: `scholar${i}@example.edu`,
      role: "student",
      is_active: true,
      avatar_url: null,
      created_at: now,
      updated_at: now,
    });
  }
  await fakeDb.collection("profiles").doc("admin-1").set({
    full_name: "Head Admin",
    email: "admin@example.edu",
    role: "admin",
    is_active: true,
    created_at: now,
    updated_at: now,
  });

  // Seed Subject + Topic 1 (unlocked for everyone) + Topic 2 (locked by default)
  await fakeDb.collection("subjects").doc("subj-physics").set({
    title: "Physics",
    slug: "physics",
    description: "Mechanics & Waves",
    display_order: 1,
    is_published: true,
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("topics").doc("topic-kinematics").set({
    subject_id: "subj-physics",
    title: "Kinematics",
    description: "Motion in 1D & 2D",
    display_order: 1,
    is_published: true,
    mastery_threshold: 90,
    assessment_config: { shuffle_questions: false, allow_retakes: true },
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("topics").doc("topic-dynamics").set({
    subject_id: "subj-physics",
    title: "Dynamics",
    description: "Newton's Laws",
    display_order: 2,
    is_published: true,
    mastery_threshold: 90,
    assessment_config: { shuffle_questions: false, allow_retakes: true },
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("question_sets").doc("set-kinematics").set({
    topic_id: "topic-kinematics",
    title: "Kinematics Set",
    is_published: true,
    is_active: true,
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("question_sets").doc("set-dynamics").set({
    topic_id: "topic-dynamics",
    title: "Dynamics Set",
    is_published: true,
    is_active: true,
    created_at: now,
    updated_at: now,
  });

  const kinematicsQIds: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const q = await createStructuredQuestion({
      questionSetId: "set-kinematics",
      questionType: "numerical",
      promptMarkdown: `What is $${i} \\times 10$?`,
      difficulty: "medium",
      displayOrder: i,
      status: "published",
      explanationPrivate: `PRIVATE_ANSWER_KEY_${i * 10}`,
      numericalAnswer: {
        value: i * 10,
        tolerance: 0,
        toleranceType: "absolute",
        unitRequired: false,
      },
    });
    kinematicsQIds.push(q.id);
  }

  await createStructuredQuestion({
    questionSetId: "set-dynamics",
    questionType: "numerical",
    promptMarkdown: "Force for $m=2, a=5$?",
    difficulty: "medium",
    displayOrder: 1,
    status: "published",
    explanationPrivate: "PRIVATE_F_EQ_MA",
    numericalAnswer: {
      value: 10,
      tolerance: 0,
      toleranceType: "absolute",
      unitRequired: false,
    },
  });

  return { kinematicsQIds };
}

/** Fast-forwards a battle's countdown timestamps so live play is immediately active in tests */
async function activateBattleClockNow(battleId: string) {
  const pastStart = new Date(Date.now() - 4_000).toISOString();
  const futureEnd = new Date(Date.now() + 240_000).toISOString();
  await fakeDb.collection("battle_challenges").doc(battleId).set(
    {
      status: "active",
      battle_starts_at: pastStart,
      battle_ends_at: futureEnd,
    },
    { merge: true }
  );
  await fakeDb.collection("battle_live_states").doc(battleId).set(
    {
      status: "active",
      battle_starts_at: pastStart,
      battle_ends_at: futureEnd,
    },
    { merge: true }
  );
}

describe("Competitive Academic Arena — Eligibility, Multi-Participant Battles, Security & Concurrency", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
  });

  it("blocks battles in locked topics across 2..N participants and permits mutually unlocked topics", async () => {
    await seedArenaEnvironment();

    // Grant stu-1 an unlock on topic-dynamics, while stu-2 and stu-3 still have it locked
    await fakeDb.collection("permanent_topic_unlocks").doc("stu-1__topic-dynamics").set({
      student_id: "stu-1",
      subject_id: "subj-physics",
      topic_id: "topic-dynamics",
      unlock_source: "qualified_attempt",
      unlocked_at: new Date().toISOString(),
    });

    // Mutual topics across stu-1, stu-2, stu-3 must ONLY include topic-kinematics
    const mutual = await getMutuallyUnlockedBattleTopics(["stu-1", "stu-2", "stu-3"]);
    expect(mutual.map((t) => t.id)).toEqual(["topic-kinematics"]);

    // stu-2 attempting to host topic-dynamics -> TOPIC_LOCKED
    await expect(
      createBattleChallenge({
        hostId: "stu-2",
        mode: "direct",
        topicId: "topic-dynamics",
        invitedIds: ["stu-1"],
        questionCount: 5,
      })
    ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.code === "TOPIC_LOCKED");

    // stu-1 attempting to invite stu-2 and stu-3 into topic-dynamics -> UNPROCESSABLE_ENTITY
    await expect(
      createBattleChallenge({
        hostId: "stu-1",
        mode: "direct",
        topicId: "topic-dynamics",
        invitedIds: ["stu-2", "stu-3"],
        questionCount: 5,
      })
    ).rejects.toSatisfy(
      (err: unknown) => isDomainError(err) && err.code === "UNPROCESSABLE_ENTITY"
    );

    // Open lobby on topic-dynamics by stu-1: stu-2 trying to join -> TOPIC_LOCKED
    const openLobby = await createBattleChallenge({
      hostId: "stu-1",
      mode: "open_lobby",
      topicId: "topic-dynamics",
      maxParticipants: 4,
      questionCount: 5,
    });

    await expect(acceptOrJoinBattle(openLobby.battle_id, "stu-2")).rejects.toSatisfy(
      (err: unknown) => isDomainError(err) && err.code === "TOPIC_LOCKED"
    );
  });

  it("runs a 4-player battle with identical question sequence, answer-key secrecy, multi-scope Elo, leaderboards, and admin rating reversal", async () => {
    await seedArenaEnvironment();

    // Create 4-player challenge (stu-1 invites stu-2, stu-3, stu-4)
    const created = await createBattleChallenge({
      hostId: "stu-1",
      mode: "direct",
      topicId: "topic-kinematics",
      invitedIds: ["stu-2", "stu-3", "stu-4"],
      maxParticipants: 4,
      questionCount: 5,
      durationSeconds: 300,
    });

    expect(created.max_participants).toBe(4);

    // Non-invited student stu-5 is blocked from joining direct challenge
    await expect(acceptOrJoinBattle(created.battle_id, "stu-5")).rejects.toSatisfy(
      (err: unknown) => isDomainError(err) && err.code === "FORBIDDEN"
    );

    await acceptOrJoinBattle(created.battle_id, "stu-2");
    await acceptOrJoinBattle(created.battle_id, "stu-3");
    const fourthJoin = await acceptOrJoinBattle(created.battle_id, "stu-4");

    // Auto-transitions to synchronized countdown when all 4 participants have joined
    expect(fourthJoin.status).toBe("countdown");
    expect(fourthJoin.battle_starts_at).toBeTruthy();

    // Non-participant stu-6 cannot inspect battle play state
    await expect(getBattlePlayState(created.battle_id, "stu-6")).rejects.toSatisfy(
      (err: unknown) => isDomainError(err) && err.code === "FORBIDDEN"
    );

    // Before countdown finishes, questions array is empty
    const prePlay = await getBattlePlayState(created.battle_id, "stu-1");
    expect(prePlay.questions).toHaveLength(0);

    await activateBattleClockNow(created.battle_id);

    // All 4 participants receive identical questions in identical sequence with ZERO answer keys
    const playStates = await Promise.all(
      ["stu-1", "stu-2", "stu-3", "stu-4"].map((uid) =>
        getBattlePlayState(created.battle_id, uid)
      )
    );
    const qOrder1 = playStates[0]!.questions.map((q) => q.id);
    expect(qOrder1).toHaveLength(5);
    for (const ps of playStates) {
      expect(ps.questions.map((q) => q.id)).toEqual(qOrder1);
      const serialized = JSON.stringify(ps);
      expect(serialized).not.toContain("PRIVATE_ANSWER_KEY_");
      expect(serialized).not.toContain("explanation_private");
    }

    // Map question ID -> true answer from prompt "$k \times 10$"
    const answerFor = (prompt: string) => {
      const m = prompt.match(/\$(\d+)/);
      return String(Number(m?.[1] ?? 1) * 10);
    };

    // stu-1 gets 5/5 (100%), stu-2 gets 4/5 (80%), stu-3 gets 2/5 (40%), stu-4 gets 1/5 (20%)
    const targetCorrectByUid: Record<string, number> = {
      "stu-1": 5,
      "stu-2": 4,
      "stu-3": 2,
      "stu-4": 1,
    };

    for (const uid of ["stu-1", "stu-2", "stu-3", "stu-4"]) {
      const target = targetCorrectByUid[uid]!;
      for (let idx = 0; idx < playStates[0]!.questions.length; idx++) {
        const q = playStates[0]!.questions[idx]!;
        const correctVal = answerFor(q.prompt_markdown);
        const submittedVal = idx < target ? correctVal : "999999";

        const subRes = await submitBattleAnswer({
          battleId: created.battle_id,
          studentId: uid,
          questionId: q.id,
          answer: { questionType: "numerical", numericValue: submittedVal },
          idempotencyKey: `idem-${uid}-${q.id}`,
        });
        expect(subRes.recorded).toBe(true);

        // Verify duplicate retry with same payload/key is idempotent
        if (idx === 0 && uid === "stu-1") {
          const dup = await submitBattleAnswer({
            battleId: created.battle_id,
            studentId: uid,
            questionId: q.id,
            answer: { questionType: "numerical", numericValue: submittedVal },
            idempotencyKey: `idem-${uid}-${q.id}`,
          });
          expect(dup.alreadyRecorded).toBe(true);

          // Verify modifying answer with a DIFFERENT value is rejected (allowAnswerModification = false)
          await expect(
            submitBattleAnswer({
              battleId: created.battle_id,
              studentId: uid,
              questionId: q.id,
              answer: { questionType: "numerical", numericValue: "77777" },
            })
          ).rejects.toSatisfy((err: unknown) => isDomainError(err) && err.code === "CONFLICT");
        }
      }
    }

    // Battle auto-finalized when 4th participant submitted final question!
    const completedState = await getBattlePlayState(created.battle_id, "stu-1");
    expect(completedState.liveState.status).toBe("completed");
    expect(completedState.result).not.toBeNull();
    expect(completedState.result!.standings.map((s) => s.uid)).toEqual([
      "stu-1",
      "stu-2",
      "stu-3",
      "stu-4",
    ]);
    expect(completedState.result!.standings[0]!.ratingDelta).toBeGreaterThan(0);
    expect(completedState.result!.standings[3]!.ratingDelta).toBeLessThan(0);

    // Winner earned verified First Victory + Precision Master + Speed Scholar badges
    const winnerBadges = completedState.result!.standings[0]!.earnedAchievements;
    expect(winnerBadges).toContain("first_victory");
    expect(winnerBadges).toContain("precision_master");

    // Global, Subject, Topic, and Weekly Leaderboards all rank stu-1 -> stu-2 -> stu-3 -> stu-4
    const [globalLb, subjectLb, topicLb, weeklyLb] = await Promise.all([
      getLeaderboard({ scopeType: "global", period: "all_time", currentStudentId: "stu-3" }),
      getLeaderboard({
        scopeType: "subject",
        scopeId: "subj-physics",
        period: "all_time",
        currentStudentId: "stu-3",
      }),
      getLeaderboard({
        scopeType: "topic",
        scopeId: "topic-kinematics",
        period: "all_time",
        currentStudentId: "stu-3",
      }),
      getLeaderboard({ scopeType: "global", period: "weekly", currentStudentId: "stu-3" }),
    ]);

    expect(globalLb.entries.map((e) => e.studentId)).toEqual(["stu-1", "stu-2", "stu-3", "stu-4"]);
    expect(subjectLb.entries.map((e) => e.studentId)).toEqual([
      "stu-1",
      "stu-2",
      "stu-3",
      "stu-4",
    ]);
    expect(topicLb.entries.map((e) => e.studentId)).toEqual(["stu-1", "stu-2", "stu-3", "stu-4"]);
    expect(weeklyLb.entries.map((e) => e.studentId)).toEqual(["stu-1", "stu-2", "stu-3", "stu-4"]);
    expect(globalLb.currentStudentEntry?.position).toBe(3);

    // Competitive profile exposes public stats without email or private attempts
    const prof1 = await getCompetitiveProfile("stu-1");
    expect(prof1.globalRank).toBe(1);
    expect(prof1.wins).toBe(1);
    expect(JSON.stringify(prof1)).not.toContain("scholar1@example.edu");

    // Admin voids and reverts ratings with audit log preservation
    await adminModerateBattle({
      adminId: "admin-1",
      battleId: created.battle_id,
      action: "void_and_revert_ratings",
      reason: "Confirmed network outage test reversal",
    });

    const profAfterRevert = await getCompetitiveProfile("stu-1");
    expect(profAfterRevert.globalRating).toBe(1200);
    expect(profAfterRevert.totalBattles).toBe(0);
  });

  it("rejects expired submissions and voids double-abandoned battles with zero rating impact", async () => {
    await seedArenaEnvironment();

    const ch = await createBattleChallenge({
      hostId: "stu-1",
      mode: "direct",
      topicId: "topic-kinematics",
      invitedIds: ["stu-2"],
      questionCount: 5,
    });
    await acceptOrJoinBattle(ch.battle_id, "stu-2");

    // Expire timer in the past with 0 submissions
    const expiredStart = new Date(Date.now() - 400_000).toISOString();
    const expiredEnd = new Date(Date.now() - 10_000).toISOString();
    await fakeDb.collection("battle_challenges").doc(ch.battle_id).set(
      {
        status: "active",
        battle_starts_at: expiredStart,
        battle_ends_at: expiredEnd,
      },
      { merge: true }
    );
    await fakeDb.collection("battle_live_states").doc(ch.battle_id).set(
      {
        status: "active",
        battle_starts_at: expiredStart,
        battle_ends_at: expiredEnd,
      },
      { merge: true }
    );

    const qDocs = await fakeDb.collection("questions").get();
    await expect(
      submitBattleAnswer({
        battleId: ch.battle_id,
        studentId: "stu-1",
        questionId: qDocs.docs[0]!.id,
        answer: { questionType: "numerical", numericValue: "10" },
      })
    ).rejects.toSatisfy(
      (err: unknown) => isDomainError(err) && err.code === "UNPROCESSABLE_ENTITY"
    );

    const voidRes = await finalizeBattleTransaction(ch.battle_id);
    expect(voidRes?.status).toBe("expired_void");
    expect(voidRes?.standings.every((s) => s.ratingDelta === 0)).toBe(true);
  });

  it("keeps Academic Status permanent and distinct across retakes (no inflation, no revocation)", async () => {
    const { kinematicsQIds } = await seedArenaEnvironment();

    // Attempt 1: 100% on Kinematics -> masters topic permanently (count = 1)
    const att1 = await startOrResumeTopicAssessment("stu-1", "topic-kinematics");
    for (let i = 0; i < kinematicsQIds.length; i++) {
      const q = att1.questions[i]!;
      const m = q.prompt_markdown.match(/\$(\d+)/);
      await submitAssessmentAnswer({
        studentId: "stu-1",
        attemptId: att1.attemptId,
        questionId: q.id,
        answer: { questionType: "numerical", numericValue: String(Number(m?.[1] ?? 1) * 10) },
        timeSpentSeconds: 5,
      });
    }

    const statusAfterFirst = await getStudentAcademicStatus("stu-1");
    expect(statusAfterFirst.distinctTopicsMastered).toBe(1);

    // Attempt 2: Retake same topic at 100% -> must NOT inflate distinctTopicsMastered beyond 1
    const att2 = await startOrResumeTopicAssessment("stu-1", "topic-kinematics");
    for (let i = 0; i < kinematicsQIds.length; i++) {
      const q = att2.questions[i]!;
      const m = q.prompt_markdown.match(/\$(\d+)/);
      await submitAssessmentAnswer({
        studentId: "stu-1",
        attemptId: att2.attemptId,
        questionId: q.id,
        answer: { questionType: "numerical", numericValue: String(Number(m?.[1] ?? 1) * 10) },
        timeSpentSeconds: 4,
      });
    }
    const statusAfterRetakeHigh = await getStudentAcademicStatus("stu-1");
    expect(statusAfterRetakeHigh.distinctTopicsMastered).toBe(1);

    // Attempt 3: Retake same topic at 0% -> latest mastery drops, but permanent Academic Status count remains 1!
    const att3 = await startOrResumeTopicAssessment("stu-1", "topic-kinematics");
    for (let i = 0; i < kinematicsQIds.length; i++) {
      const q = att3.questions[i]!;
      await submitAssessmentAnswer({
        studentId: "stu-1",
        attemptId: att3.attemptId,
        questionId: q.id,
        answer: { questionType: "numerical", numericValue: "-999" },
        timeSpentSeconds: 3,
      });
    }
    const statusAfterRetakeLow = await getStudentAcademicStatus("stu-1");
    expect(statusAfterRetakeLow.distinctTopicsMastered).toBe(1);
  });

  it("handles 60 concurrent live submissions + matchmaking under optimistic-concurrency contention without data corruption", async () => {
    await seedArenaEnvironment();

    // Seed 12 students total for concurrent matchmaking & simultaneous multi-player battles
    const now = new Date().toISOString();
    for (let i = 7; i <= 12; i++) {
      await fakeDb.collection("profiles").doc(`stu-${i}`).set({
        full_name: `Scholar ${i}`,
        email: `scholar${i}@example.edu`,
        role: "student",
        is_active: true,
        avatar_url: null,
        created_at: now,
        updated_at: now,
      });
    }

    // Matchmaking pair test
    const mm1 = await enterMatchmakingQueue({ studentId: "stu-1", desiredParticipants: 2 });
    expect(mm1.status).toBe("searching");
    const mm2 = await enterMatchmakingQueue({ studentId: "stu-2", desiredParticipants: 2 });
    expect(mm2.status).toBe("matched");
    expect(mm2.battleId).toBeTruthy();

    // Create three 4-player battles (12 participant slots x 5 questions = 60 concurrent submissions!)
    const groups = [
      ["stu-1", "stu-2", "stu-3", "stu-4"],
      ["stu-5", "stu-6", "stu-7", "stu-8"],
      ["stu-9", "stu-10", "stu-11", "stu-12"],
    ];

    const battleIds: string[] = [];
    for (const grp of groups) {
      const b = await createBattleChallenge({
        hostId: grp[0]!,
        mode: "direct",
        topicId: "topic-kinematics",
        invitedIds: grp.slice(1),
        maxParticipants: 4,
        questionCount: 5,
      });
      for (const uid of grp.slice(1)) {
        await acceptOrJoinBattle(b.battle_id, uid);
      }
      await activateBattleClockNow(b.battle_id);
      battleIds.push(b.battle_id);
    }

    // Fire 60 concurrent submissions across all 3 battles simultaneously!
    const tasks: Promise<unknown>[] = [];
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const bId = battleIds[gIdx]!;
      const grp = groups[gIdx]!;
      const ps = await getBattlePlayState(bId, grp[0]!);

      for (let uIdx = 0; uIdx < grp.length; uIdx++) {
        const uid = grp[uIdx]!;
        for (let qIdx = 0; qIdx < ps.questions.length; qIdx++) {
          const q = ps.questions[qIdx]!;
          const m = q.prompt_markdown.match(/\$(\d+)/);
          const correctVal = String(Number(m?.[1] ?? 1) * 10);
          const val = qIdx <= uIdx ? correctVal : "0";
          tasks.push(
            submitBattleAnswer({
              battleId: bId,
              studentId: uid,
              questionId: q.id,
              answer: { questionType: "numerical", numericValue: val },
            })
          );
        }
      }
    }

    expect(tasks).toHaveLength(60);
    await Promise.all(tasks);

    // Verify every single battle finalized cleanly with all 4 standings and accurate counts
    for (const bId of battleIds) {
      const resSnap = await fakeDb.collection("battle_results").doc(bId).get();
      expect(resSnap.exists).toBe(true);
      const summary = resSnap.data()!;
      expect(summary.status).toBe("completed");
      expect((summary.standings as unknown[]).length).toBe(4);
    }
  });
});
