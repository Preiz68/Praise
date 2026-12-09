import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/test/fake-firestore";

let fakeDb: FakeFirestore;

vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => fakeDb,
  SESSION_COOKIE_NAME: "__session",
  SESSION_MAX_AGE_SECONDS: 432000,
}));

import {
  cleanupOrphanedUserData,
  purgeUserConnectedData,
  resetCleanupThrottleForTests,
} from "@/modules/users/cleanup";
import { getAdminOverviewAnalytics } from "@/modules/performance-analytics/service";

async function seedStudentWithHistory(studentId: string, name: string) {
  const now = new Date().toISOString();
  await fakeDb.collection("profiles").doc(studentId).set({
    full_name: name,
    email: `${studentId}@example.edu`,
    role: "student",
    is_active: true,
    created_at: now,
    updated_at: now,
  });

  await fakeDb.collection("assessment_attempts").doc(`att-${studentId}`).set({
    student_id: studentId,
    subject_id: "sub-1",
    topic_id: "top-1",
    status: "completed",
    score_percentage: 85,
    is_qualified: false,
    active_duration_seconds: 120,
    completed_at: now,
  });

  await fakeDb.collection("assessment_responses").doc(`att-${studentId}__q1`).set({
    attempt_id: `att-${studentId}`,
    student_id: studentId,
    question_id: "q1",
    is_correct: true,
  });

  await fakeDb.collection("student_topic_progress").doc(`${studentId}__top-1`).set({
    student_id: studentId,
    topic_id: "top-1",
    latest_score: 85,
    latest_qualified: false,
    completed_attempts_count: 1,
  });

  await fakeDb.collection("permanent_topic_unlocks").doc(`${studentId}__top-1`).set({
    student_id: studentId,
    subject_id: "sub-1",
    topic_id: "top-1",
    unlock_source: "initial_topic",
    unlocked_at: now,
  });

  await fakeDb.collection("activity_sessions").doc(`act-${studentId}`).set({
    student_id: studentId,
    activity_date: now.slice(0, 10),
    active_seconds: 300,
  });

  await fakeDb.collection("practice_attempts").doc(`patt-${studentId}`).set({
    student_id: studentId,
    subject_id: "sub-1",
    status: "completed",
    score_percentage: 90,
  });

  await fakeDb.collection("practice_responses").doc(`patt-${studentId}__pq1`).set({
    practice_attempt_id: `patt-${studentId}`,
    student_id: studentId,
    is_correct: true,
  });

  await fakeDb.collection("competitive_profiles").doc(studentId).set({
    student_id: studentId,
    wins: 1,
  });

  await fakeDb.collection("competitive_ratings").doc(`${studentId}__global__all`).set({
    student_id: studentId,
    scope_key: "global__all",
    rating: 1210,
    battles_count: 1,
  });

  await fakeDb.collection("rating_history").doc(`rh-${studentId}`).set({
    student_id: studentId,
    delta: 10,
  });

  await fakeDb.collection("matchmaking_queue").doc(studentId).set({
    student_id: studentId,
    status: "searching",
  });
}

describe("User Deletion & Orphaned Data Cleanup", () => {
  beforeEach(() => {
    fakeDb = new FakeFirestore();
    resetCleanupThrottleForTests();
  });

  it("clears all attempts, history, and arena records when all students are deleted from Firestore", async () => {
    await fakeDb.collection("profiles").doc("admin-1").set({
      full_name: "Admin",
      email: "admin@example.edu",
      role: "admin",
      is_active: true,
    });
    await fakeDb.collection("subjects").doc("sub-1").set({ title: "Algebra" });
    await fakeDb.collection("topics").doc("top-1").set({ subject_id: "sub-1", title: "Linear Equations" });

    await seedStudentWithHistory("stu-1", "Alice");
    await seedStudentWithHistory("stu-2", "Bob");

    await fakeDb.collection("battle_challenges").doc("bat-1").set({
      participant_ids: ["stu-1", "stu-2"],
      status: "completed",
    });
    await fakeDb.collection("battle_live_states").doc("bat-1").set({
      participant_ids: ["stu-1", "stu-2"],
      status: "completed",
    });
    await fakeDb.collection("battle_results").doc("bat-1").set({
      participant_ids: ["stu-1", "stu-2"],
    });
    await fakeDb.collection("battle_reports").doc("rep-1").set({
      battle_id: "bat-1",
      reporter_id: "stu-1",
    });
    await fakeDb.collection("leaderboard_snapshots").doc("global__all__all_time").set({
      entries: [{ studentId: "stu-1" }],
      updated_at: new Date().toISOString(),
    });

    // Simulate deleting all student profiles directly in Firestore Console
    await fakeDb.collection("profiles").doc("stu-1").delete();
    await fakeDb.collection("profiles").doc("stu-2").delete();

    // Dashboard analytics should immediately reflect 0 students & 0 attempts AND purge orphaned data
    const overview = await getAdminOverviewAnalytics();

    expect(overview.kpis.totalStudents).toBe(0);
    expect(overview.kpis.activeStudents).toBe(0);
    expect(overview.kpis.totalCompletedAttempts).toBe(0);
    expect(overview.kpis.overallPerformance).toBeNull();
    expect(overview.strugglingTopics).toHaveLength(0);
    expect(overview.recentAttempts).toHaveLength(0);
    expect(overview.recentUnlocks).toHaveLength(0);

    // Verify all orphaned collections are actually cleared from Firestore
    expect((await fakeDb.collection("assessment_attempts").get()).size).toBe(0);
    expect((await fakeDb.collection("assessment_responses").get()).size).toBe(0);
    expect((await fakeDb.collection("student_topic_progress").get()).size).toBe(0);
    expect((await fakeDb.collection("permanent_topic_unlocks").get()).size).toBe(0);
    expect((await fakeDb.collection("activity_sessions").get()).size).toBe(0);
    expect((await fakeDb.collection("practice_attempts").get()).size).toBe(0);
    expect((await fakeDb.collection("practice_responses").get()).size).toBe(0);
    expect((await fakeDb.collection("competitive_profiles").get()).size).toBe(0);
    expect((await fakeDb.collection("competitive_ratings").get()).size).toBe(0);
    expect((await fakeDb.collection("rating_history").get()).size).toBe(0);
    expect((await fakeDb.collection("matchmaking_queue").get()).size).toBe(0);
    expect((await fakeDb.collection("battle_challenges").get()).size).toBe(0);
    expect((await fakeDb.collection("battle_live_states").get()).size).toBe(0);
    expect((await fakeDb.collection("battle_results").get()).size).toBe(0);
    expect((await fakeDb.collection("battle_reports").get()).size).toBe(0);
    expect((await fakeDb.collection("leaderboard_snapshots").get()).size).toBe(0);
  });

  it("purges only deleted student records while preserving remaining active students", async () => {
    await seedStudentWithHistory("stu-keep", "Keep Me");
    await seedStudentWithHistory("stu-del", "Delete Me");

    await fakeDb.collection("profiles").doc("stu-del").delete();

    const result = await cleanupOrphanedUserData({ force: true });
    expect(result.errors).toEqual([]);
    expect(result.orphanedUserIds).toEqual(["stu-del"]);
    expect(result.deletedCount).toBeGreaterThanOrEqual(11);

    // Remaining student's records are completely intact
    expect((await fakeDb.collection("assessment_attempts").get()).docs.map((d) => d.id)).toEqual([
      "att-stu-keep",
    ]);
    expect((await fakeDb.collection("practice_attempts").get()).docs.map((d) => d.id)).toEqual([
      "patt-stu-keep",
    ]);
    expect((await fakeDb.collection("competitive_profiles").get()).docs.map((d) => d.id)).toEqual([
      "stu-keep",
    ]);
  });

  it("purgeUserConnectedData removes all data for an explicitly deleted user ID", async () => {
    await seedStudentWithHistory("stu-1", "User 1");
    await seedStudentWithHistory("stu-2", "User 2");

    await fakeDb.collection("profiles").doc("stu-1").delete();
    const res = await purgeUserConnectedData(["stu-1"]);

    expect(res.errors).toEqual([]);
    expect(res.deletedCount).toBeGreaterThan(0);
    expect((await fakeDb.collection("assessment_attempts").get()).docs.map((d) => d.id)).toEqual([
      "att-stu-2",
    ]);
    expect((await fakeDb.collection("student_topic_progress").get()).docs.map((d) => d.id)).toEqual([
      "stu-2__top-1",
    ]);
  });
});
