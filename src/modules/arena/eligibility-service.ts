import { getAdminDb } from "@/lib/firebase/admin";
import { getArenaConfig } from "@/modules/arena/config";
import { getStudentAcademicStatus } from "@/modules/arena/profile-service";

export interface EligibleTopicInfo {
  id: string;
  subjectId: string;
  subjectTitle: string;
  title: string;
  displayOrder: number;
  availableQuestionsCount: number;
}

/**
 * Computes the exact set of battle-eligible topics unlocked by a specific student.
 * Never returns locked topics or topics lacking published structured questions.
 */
export async function getStudentUnlockedEligibleTopics(
  studentId: string,
  minQuestionsRequired = 1
): Promise<Map<string, EligibleTopicInfo>> {
  const db = getAdminDb();

  const [subjectsSnap, topicsSnap, unlocksSnap, setsSnap, questionsSnap] = await Promise.all([
    db.collection("subjects").where("is_published", "==", true).get(),
    db.collection("topics").where("is_published", "==", true).get(),
    db.collection("permanent_topic_unlocks").where("student_id", "==", studentId).get(),
    db
      .collection("question_sets")
      .where("is_published", "==", true)
      .where("is_active", "==", true)
      .get(),
    db.collection("questions").where("status", "==", "published").get(),
  ]);

  const subjectMap = new Map(
    subjectsSnap.docs.map((s) => [
      s.id,
      { title: String(s.data().title ?? ""), order: Number(s.data().display_order ?? 1) },
    ])
  );

  const unlockSet = new Set(unlocksSnap.docs.map((u) => String(u.data().topic_id)));

  // Count published questions per topic across active published question sets
  const setToTopic = new Map<string, string>();
  for (const s of setsSnap.docs) {
    setToTopic.set(s.id, String(s.data().topic_id));
  }

  const questionCountByTopic = new Map<string, number>();
  for (const q of questionsSnap.docs) {
    const tid = setToTopic.get(String(q.data().question_set_id));
    if (!tid) continue;
    questionCountByTopic.set(tid, (questionCountByTopic.get(tid) ?? 0) + 1);
  }

  // Group published topics by published subject to identify Topic 1 (lowest display_order)
  const topicsBySubject = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
  for (const t of topicsSnap.docs) {
    const sid = String(t.data().subject_id);
    if (!subjectMap.has(sid)) continue;
    const arr = topicsBySubject.get(sid) ?? [];
    arr.push(t);
    topicsBySubject.set(sid, arr);
  }

  const eligible = new Map<string, EligibleTopicInfo>();

  for (const [sid, list] of topicsBySubject.entries()) {
    const sorted = [...list].sort(
      (a, b) => Number(a.data().display_order ?? 1) - Number(b.data().display_order ?? 1)
    );
    const subTitle = subjectMap.get(sid)?.title ?? "Subject";

    sorted.forEach((tDoc, index) => {
      const isUnlocked = index === 0 || unlockSet.has(tDoc.id);
      if (!isUnlocked) return;

      const qCount = questionCountByTopic.get(tDoc.id) ?? 0;
      if (qCount < minQuestionsRequired) return;

      eligible.set(tDoc.id, {
        id: tDoc.id,
        subjectId: sid,
        subjectTitle: subTitle,
        title: String(tDoc.data().title ?? "Topic"),
        displayOrder: Number(tDoc.data().display_order ?? index + 1),
        availableQuestionsCount: qCount,
      });
    });
  }

  return eligible;
}

/**
 * Pure set intersection helper across 1..N students' unlocked topic ID sets.
 */
export function intersectUnlockedTopicSets(sets: readonly ReadonlySet<string>[]): string[] {
  if (sets.length === 0) return [];
  const [first, ...rest] = sets;
  if (!first) return [];
  const mutual: string[] = [];
  for (const topicId of first) {
    if (rest.every((s) => s.has(topicId))) {
      mutual.push(topicId);
    }
  }
  return mutual;
}

/**
 * Computes mutually unlocked battle topics across 1 or more students (supports 2..N battles).
 */
export async function getMutuallyUnlockedBattleTopics(
  studentIds: readonly string[],
  minQuestionsRequired = 1
): Promise<EligibleTopicInfo[]> {
  const uniqueIds = Array.from(new Set(studentIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const maps = await Promise.all(
    uniqueIds.map((uid) => getStudentUnlockedEligibleTopics(uid, minQuestionsRequired))
  );

  const mutualIds = intersectUnlockedTopicSets(maps.map((m) => new Set(m.keys())));
  const baseMap = maps[0]!;

  return mutualIds
    .map((id) => baseMap.get(id)!)
    .filter(Boolean)
    .sort(
      (a, b) =>
        a.subjectTitle.localeCompare(b.subjectTitle) || a.displayOrder - b.displayOrder
    );
}

/**
 * Lists active student opponents with their public rating, Academic Status,
 * and count of mutually unlocked topics with currentStudentId.
 */
export async function listEligibleOpponents(currentStudentId: string, searchQuery = "") {
  const db = getAdminDb();
  const arenaConfig = await getArenaConfig();
  const q = searchQuery.trim().toLowerCase();

  const [myTopics, studentsSnap, compProfilesSnap, globalRatingsSnap] = await Promise.all([
    getStudentUnlockedEligibleTopics(currentStudentId, 1),
    db.collection("profiles").where("role", "==", "student").where("is_active", "==", true).get(),
    db.collection("competitive_profiles").get(),
    db.collection("competitive_ratings").where("scope_key", "==", "global__all").get(),
  ]);

  const compMap = new Map(compProfilesSnap.docs.map((d) => [d.id, d.data()]));
  const ratingMap = new Map(
    globalRatingsSnap.docs.map((d) => [String(d.data().student_id), d.data()])
  );

  const candidates = studentsSnap.docs
    .filter((d) => d.id !== currentStudentId)
    .filter((d) => {
      if (!q) return true;
      return String(d.data().full_name ?? "").toLowerCase().includes(q);
    })
    .slice(0, 40);

  const enriched = await Promise.all(
    candidates.map(async (doc) => {
      const uid = doc.id;
      const pData = doc.data();
      const comp = compMap.get(uid);
      const rDoc = ratingMap.get(uid);
      const oppTopics = await getStudentUnlockedEligibleTopics(uid, 1);
      const mutualIds = intersectUnlockedTopicSets([
        new Set(myTopics.keys()),
        new Set(oppTopics.keys()),
      ]);

      let level = Number(comp?.academic_level ?? 0);
      let title = String(comp?.academic_title ?? "");
      if (!level || !title) {
        const st = await getStudentAcademicStatus(uid);
        level = st.level;
        title = st.title;
      }

      const battles = Number(rDoc?.battles_count ?? comp?.total_battles ?? 0);
      return {
        studentId: uid,
        displayName: String(pData.full_name ?? "Student"),
        avatarUrl: (pData.avatar_url as string | null) ?? null,
        academicLevel: level,
        academicTitle: title,
        globalRating: Number(rDoc?.rating ?? comp?.global_rating ?? arenaConfig.initialRating),
        provisional: battles < arenaConfig.provisionalBattlesCount,
        totalBattles: battles,
        mutualTopicsCount: mutualIds.length,
        mutualTopicIds: mutualIds,
      };
    })
  );

  return enriched.sort((a, b) => b.globalRating - a.globalRating);
}
