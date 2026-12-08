import crypto from "node:crypto";
import { getAdminDb } from "@/lib/firebase/admin";
import { Errors } from "@/lib/http/errors";
import { logAdminAudit } from "@/modules/auth/server";
import { verifySubmittedAnswer, type AcceptedAnswerRecord } from "@/modules/answer-verification";
import { fetchSanitizedQuestionsByIds } from "@/modules/question-bank/service";
import { getArenaConfig } from "@/modules/arena/config";
import {
  getStudentUnlockedEligibleTopics,
  intersectUnlockedTopicSets,
  type EligibleTopicInfo,
} from "@/modules/arena/eligibility-service";
import {
  getCompetitiveProfile,
  getStudentAcademicStatus,
} from "@/modules/arena/profile-service";
import {
  computeMultiplayerEloDeltas,
  rankBattleParticipants,
  type MultiplayerEloInput,
  type RawBattleParticipantMetrics,
} from "@/modules/arena/rating-engine";
import {
  computeCurrentPeriodKeys,
  invalidateLeaderboardSnapshots,
} from "@/modules/arena/leaderboard-service";
import { evaluateAndAwardAchievements } from "@/modules/arena/achievements";
import type {
  ActiveBattlePlayPayload,
  ArenaPlatformConfig,
  BattleLiveStateDoc,
  BattleMode,
  BattleParticipantStanding,
  BattleResultSummary,
  BattleStatus,
  LiveParticipantTelemetry,
} from "@/types/arena";
import type { SubmittedAnswerPayload } from "@/types/domain";

export const BATTLE_COUNTDOWN_MS = 5_000;
const SUBMISSION_GRACE_MS = 1_500;
const MATCHMAKING_TICKET_TTL_MS = 120_000;

function shuffleUniform<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

async function buildParticipantTelemetry(
  studentId: string,
  isHost: boolean,
  arenaConfig: ArenaPlatformConfig,
  nowIso: string
): Promise<LiveParticipantTelemetry> {
  const db = getAdminDb();
  const [profileSnap, globalRatingSnap, academicStatus] = await Promise.all([
    db.collection("profiles").doc(studentId).get(),
    db.collection("competitive_ratings").doc(`${studentId}__global__all`).get(),
    getStudentAcademicStatus(studentId),
  ]);

  if (!profileSnap.exists || !profileSnap.data()?.is_active) {
    throw Errors.accountInactive();
  }
  if (profileSnap.data()?.role !== "student") {
    throw Errors.forbidden("Only active student accounts may enter Academic Battles.");
  }

  const pData = profileSnap.data()!;
  const rData = globalRatingSnap.data();
  const battles = Number(rData?.battles_count ?? 0);

  return {
    uid: studentId,
    displayName: String(pData.full_name ?? "Student"),
    avatarUrl: (pData.avatar_url as string | null) ?? null,
    academicLevel: academicStatus.level,
    academicTitle: academicStatus.title,
    rating: Number(rData?.rating ?? arenaConfig.initialRating),
    provisional: battles < arenaConfig.provisionalBattlesCount,
    isHost,
    joinedAt: nowIso,
    answeredCount: 0,
    finishedAt: null,
  };
}

async function selectBattleQuestionSnapshot(
  topicId: string,
  requestedCount: number,
  arenaConfig: ArenaPlatformConfig
): Promise<string[]> {
  const db = getAdminDb();
  const setsSnap = await db
    .collection("question_sets")
    .where("topic_id", "==", topicId)
    .where("is_published", "==", true)
    .where("is_active", "==", true)
    .get();

  if (setsSnap.empty) {
    throw Errors.unprocessable(
      "This topic has no active published question set available for battles.",
      "NO_ACTIVE_QUESTION_SET"
    );
  }

  const activeSetIds = new Set(setsSnap.docs.map((d) => d.id));
  const questionsSnap = await db
    .collection("questions")
    .where("status", "==", "published")
    .get();

  let candidates = questionsSnap.docs.filter((d) =>
    activeSetIds.has(String(d.data().question_set_id))
  );

  if (arenaConfig.difficultyFilter !== "all") {
    candidates = candidates.filter(
      (d) => String(d.data().difficulty ?? "medium") === arenaConfig.difficultyFilter
    );
  }

  if (candidates.length === 0) {
    throw Errors.unprocessable(
      arenaConfig.difficultyFilter === "all"
        ? "This topic has no published questions available for Academic Battles."
        : `No published '${arenaConfig.difficultyFilter}' questions exist in this topic.`,
      "NO_PUBLISHED_QUESTIONS"
    );
  }

  const shuffled = shuffleUniform(candidates.map((d) => d.id));
  return shuffled.slice(0, Math.min(requestedCount, shuffled.length));
}

export async function createBattleChallenge(params: {
  hostId: string;
  mode: "direct" | "open_lobby";
  topicId: string;
  invitedIds?: string[];
  maxParticipants?: number;
  questionCount?: number;
  durationSeconds?: number;
}): Promise<BattleLiveStateDoc> {
  const db = getAdminDb();
  const arenaConfig = await getArenaConfig();

  if (!arenaConfig.battlesEnabled) {
    throw Errors.forbidden("Academic Battles are currently paused by an administrator.");
  }

  if (params.mode === "open_lobby" && (!arenaConfig.openLobbiesEnabled || arenaConfig.inviteOnly)) {
    throw Errors.forbidden(
      "Open challenge lobbies are currently disabled. Send a direct student invitation instead."
    );
  }

  const uniqueInvitedIds = Array.from(
    new Set((params.invitedIds ?? []).filter((uid) => uid && uid !== params.hostId))
  );

  if (params.mode === "direct" && uniqueInvitedIds.length === 0) {
    throw Errors.validation("Select at least one opponent to invite.");
  }

  const requestedMax =
    params.mode === "direct"
      ? Math.max(params.maxParticipants ?? 2, uniqueInvitedIds.length + 1)
      : (params.maxParticipants ?? 2);

  if (requestedMax < 2 || requestedMax > arenaConfig.maxParticipantsLimit) {
    throw Errors.validation(
      `Battle participant count must be between 2 and ${arenaConfig.maxParticipantsLimit}.`
    );
  }

  const requestedQuestionCount = params.questionCount ?? arenaConfig.defaultQuestionCount;
  if (!arenaConfig.allowedQuestionCounts.includes(requestedQuestionCount)) {
    throw Errors.validation(
      `Allowed question counts: ${arenaConfig.allowedQuestionCounts.join(", ")}.`
    );
  }

  const durationSeconds = params.durationSeconds ?? arenaConfig.defaultDurationSeconds;
  if (!arenaConfig.allowedDurationsSeconds.includes(durationSeconds)) {
    throw Errors.validation(
      `Allowed battle durations: ${arenaConfig.allowedDurationsSeconds
        .map((s) => `${Math.round(s / 60)}m`)
        .join(", ")}.`
    );
  }

  // Strict topic unlock check across host + EVERY invited student
  const hostTopics = await getStudentUnlockedEligibleTopics(params.hostId, 1);
  const topicMeta = hostTopics.get(params.topicId);
  if (!topicMeta) {
    throw Errors.topicLocked(
      "You can only create Academic Battles in topics you have unlocked."
    );
  }

  if (uniqueInvitedIds.length > 0) {
    const invitedTopicMaps = await Promise.all(
      uniqueInvitedIds.map((uid) => getStudentUnlockedEligibleTopics(uid, 1))
    );
    const missingOpponent = invitedTopicMaps.some((m) => !m.has(params.topicId));
    if (missingOpponent) {
      throw Errors.unprocessable(
        "One or more invited opponents have not unlocked this topic yet. Choose a mutually unlocked topic."
      );
    }
  }

  const nowIso = new Date().toISOString();
  const [questionSnapshot, hostTelemetry] = await Promise.all([
    selectBattleQuestionSnapshot(params.topicId, requestedQuestionCount, arenaConfig),
    buildParticipantTelemetry(params.hostId, true, arenaConfig, nowIso),
  ]);

  const battleRef = db.collection("battle_challenges").doc();
  const battleId = battleRef.id;
  const status: BattleStatus = params.mode === "direct" ? "pending_invite" : "lobby";

  const liveState: BattleLiveStateDoc = {
    battle_id: battleId,
    mode: params.mode,
    status,
    host_id: params.hostId,
    subject_id: topicMeta.subjectId,
    subject_title: topicMeta.subjectTitle,
    topic_id: topicMeta.id,
    topic_title: topicMeta.title,
    question_count: questionSnapshot.length,
    duration_seconds: durationSeconds,
    max_participants: requestedMax,
    allow_answer_modification: arenaConfig.allowAnswerModification,
    participant_ids: [params.hostId],
    invited_ids: uniqueInvitedIds,
    countdown_starts_at: null,
    battle_starts_at: null,
    battle_ends_at: null,
    participants: {
      [params.hostId]: hostTelemetry,
    },
    updated_at: nowIso,
  };

  const batch = db.batch();
  batch.set(battleRef, {
    ...liveState,
    question_snapshot: questionSnapshot,
    difficulty_filter: arenaConfig.difficultyFilter,
    suspicious_flag: null,
    created_at: nowIso,
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
  batch.set(db.collection("battle_live_states").doc(battleId), liveState);
  batch.set(db.collection("battle_participants").doc(`${battleId}__${params.hostId}`), {
    battle_id: battleId,
    student_id: params.hostId,
    is_host: true,
    joined_at: nowIso,
    submitted_count: 0,
    correct_count: 0,
    total_response_ms: 0,
    completion_time_ms: 0,
    last_answered_at: null,
    finished_at: null,
  });

  await batch.commit();
  return liveState;
}

export async function acceptOrJoinBattle(
  battleId: string,
  studentId: string
): Promise<BattleLiveStateDoc> {
  const db = getAdminDb();
  const arenaConfig = await getArenaConfig();
  if (!arenaConfig.battlesEnabled) {
    throw Errors.forbidden("Academic Battles are currently paused by an administrator.");
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const [unlockedTopics, telemetry] = await Promise.all([
    getStudentUnlockedEligibleTopics(studentId, 1),
    buildParticipantTelemetry(studentId, false, arenaConfig, nowIso),
  ]);

  return db.runTransaction(async (tx) => {
    const challengeRef = db.collection("battle_challenges").doc(battleId);
    const liveRef = db.collection("battle_live_states").doc(battleId);
    const partRef = db.collection("battle_participants").doc(`${battleId}__${studentId}`);

    const [challengeSnap, liveSnap] = await Promise.all([
      tx.get(challengeRef),
      tx.get(liveRef),
    ]);

    if (!challengeSnap.exists || !liveSnap.exists) {
      throw Errors.notFound("Battle challenge not found.");
    }

    const challenge = challengeSnap.data()!;
    const live = liveSnap.data() as BattleLiveStateDoc;
    const participantIds = (challenge.participant_ids as string[]) ?? [];

    // Idempotent join if already a participant
    if (participantIds.includes(studentId)) {
      return live;
    }

    if (challenge.status !== "pending_invite" && challenge.status !== "lobby") {
      throw Errors.conflict("This battle is no longer accepting participants.");
    }

    const topicId = String(challenge.topic_id);
    if (!unlockedTopics.has(topicId)) {
      throw Errors.topicLocked(
        "You cannot join this battle because you have not unlocked the selected topic yet."
      );
    }

    const invitedIds = (challenge.invited_ids as string[]) ?? [];
    if (challenge.mode === "direct" && !invitedIds.includes(studentId)) {
      throw Errors.forbidden("This challenge is restricted to invited students.");
    }

    const maxParticipants = Number(challenge.max_participants ?? 2);
    if (participantIds.length >= maxParticipants) {
      throw Errors.conflict("This battle lobby has already reached maximum capacity.");
    }

    const nextParticipantIds = [...participantIds, studentId];
    const shouldStartCountdown = nextParticipantIds.length >= maxParticipants;
    const nextStatus: BattleStatus = shouldStartCountdown
      ? "countdown"
      : nextParticipantIds.length >= 2
        ? "lobby"
        : (challenge.status as BattleStatus);

    const durationSeconds = Number(challenge.duration_seconds ?? arenaConfig.defaultDurationSeconds);
    const countdownStartsAt = shouldStartCountdown ? nowIso : null;
    const battleStartsAt = shouldStartCountdown
      ? new Date(nowMs + BATTLE_COUNTDOWN_MS).toISOString()
      : null;
    const battleEndsAt = shouldStartCountdown
      ? new Date(nowMs + BATTLE_COUNTDOWN_MS + durationSeconds * 1000).toISOString()
      : null;

    const updatedParticipants: Record<string, LiveParticipantTelemetry> = {
      ...(live.participants ?? {}),
      [studentId]: telemetry,
    };

    const nextLiveState: BattleLiveStateDoc = {
      ...live,
      status: nextStatus,
      participant_ids: nextParticipantIds,
      countdown_starts_at: countdownStartsAt,
      battle_starts_at: battleStartsAt,
      battle_ends_at: battleEndsAt,
      participants: updatedParticipants,
      updated_at: nowIso,
    };

    tx.set(
      challengeRef,
      {
        status: nextStatus,
        participant_ids: nextParticipantIds,
        countdown_starts_at: countdownStartsAt,
        battle_starts_at: battleStartsAt,
        battle_ends_at: battleEndsAt,
        participants: updatedParticipants,
        updated_at: nowIso,
      },
      { merge: true }
    );
    tx.set(liveRef, nextLiveState);
    tx.set(partRef, {
      battle_id: battleId,
      student_id: studentId,
      is_host: false,
      joined_at: nowIso,
      submitted_count: 0,
      correct_count: 0,
      total_response_ms: 0,
      completion_time_ms: 0,
      last_answered_at: null,
      finished_at: null,
    });

    return nextLiveState;
  });
}

/**
 * Allows the host of a multi-participant (3..N) lobby/challenge to start the synchronized
 * countdown once at least 2 participants have joined.
 */
export async function launchBattleLobby(
  battleId: string,
  hostId: string
): Promise<BattleLiveStateDoc> {
  const db = getAdminDb();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  return db.runTransaction(async (tx) => {
    const challengeRef = db.collection("battle_challenges").doc(battleId);
    const liveRef = db.collection("battle_live_states").doc(battleId);

    const [challengeSnap, liveSnap] = await Promise.all([
      tx.get(challengeRef),
      tx.get(liveRef),
    ]);

    if (!challengeSnap.exists || !liveSnap.exists) {
      throw Errors.notFound("Battle lobby not found.");
    }

    const challenge = challengeSnap.data()!;
    const live = liveSnap.data() as BattleLiveStateDoc;

    if (challenge.host_id !== hostId) {
      throw Errors.forbidden("Only the challenge host can launch the battle early.");
    }

    if (challenge.status === "countdown" || challenge.status === "active") {
      return live;
    }

    if (challenge.status !== "pending_invite" && challenge.status !== "lobby") {
      throw Errors.conflict("This battle cannot be launched in its current state.");
    }

    const participantIds = (challenge.participant_ids as string[]) ?? [];
    if (participantIds.length < 2) {
      throw Errors.unprocessable("At least 2 students must be in the lobby before launching.");
    }

    const durationSeconds = Number(challenge.duration_seconds ?? 300);
    const battleStartsAt = new Date(nowMs + BATTLE_COUNTDOWN_MS).toISOString();
    const battleEndsAt = new Date(
      nowMs + BATTLE_COUNTDOWN_MS + durationSeconds * 1000
    ).toISOString();

    const nextLiveState: BattleLiveStateDoc = {
      ...live,
      status: "countdown",
      countdown_starts_at: nowIso,
      battle_starts_at: battleStartsAt,
      battle_ends_at: battleEndsAt,
      updated_at: nowIso,
    };

    tx.set(
      challengeRef,
      {
        status: "countdown",
        countdown_starts_at: nowIso,
        battle_starts_at: battleStartsAt,
        battle_ends_at: battleEndsAt,
        updated_at: nowIso,
      },
      { merge: true }
    );
    tx.set(liveRef, nextLiveState);

    return nextLiveState;
  });
}

export async function declineOrCancelBattle(
  battleId: string,
  studentId: string
): Promise<{ status: BattleStatus }> {
  const db = getAdminDb();
  const nowIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const challengeRef = db.collection("battle_challenges").doc(battleId);
    const liveRef = db.collection("battle_live_states").doc(battleId);
    const partRef = db.collection("battle_participants").doc(`${battleId}__${studentId}`);

    const [challengeSnap, liveSnap] = await Promise.all([
      tx.get(challengeRef),
      tx.get(liveRef),
    ]);

    if (!challengeSnap.exists || !liveSnap.exists) {
      throw Errors.notFound("Battle challenge not found.");
    }

    const challenge = challengeSnap.data()!;
    const live = liveSnap.data() as BattleLiveStateDoc;

    if (challenge.status !== "pending_invite" && challenge.status !== "lobby") {
      throw Errors.conflict("Cannot cancel or leave a battle that has already started.");
    }

    const participantIds = (challenge.participant_ids as string[]) ?? [];
    const invitedIds = (challenge.invited_ids as string[]) ?? [];

    if (challenge.host_id === studentId) {
      tx.set(challengeRef, { status: "declined", updated_at: nowIso }, { merge: true });
      tx.set(liveRef, { ...live, status: "declined", updated_at: nowIso });
      return { status: "declined" };
    }

    if (!participantIds.includes(studentId) && !invitedIds.includes(studentId)) {
      throw Errors.forbidden("You are not part of this challenge.");
    }

    const nextInvited = invitedIds.filter((id) => id !== studentId);
    const nextParticipants = participantIds.filter((id) => id !== studentId);
    const nextTelemetry = { ...(live.participants ?? {}) };
    delete nextTelemetry[studentId];

    const shouldClose =
      challenge.mode === "direct" &&
      nextInvited.length === 0 &&
      nextParticipants.length < 2;

    const nextStatus: BattleStatus = shouldClose ? "declined" : (challenge.status as BattleStatus);

    tx.set(
      challengeRef,
      {
        status: nextStatus,
        participant_ids: nextParticipants,
        invited_ids: nextInvited,
        participants: nextTelemetry,
        updated_at: nowIso,
      },
      { merge: true }
    );
    tx.set(liveRef, {
      ...live,
      status: nextStatus,
      participant_ids: nextParticipants,
      invited_ids: nextInvited,
      participants: nextTelemetry,
      updated_at: nowIso,
    });
    tx.delete(partRef);

    return { status: nextStatus };
  });
}

/**
 * Open Matchmaking Queue (supports 2..N participant automated matching with mutual topic unlock guarantee).
 */
export async function enterMatchmakingQueue(params: {
  studentId: string;
  subjectId?: string | null;
  topicId?: string | null;
  desiredParticipants?: number;
}): Promise<{
  status: "searching" | "matched";
  battleId: string | null;
  eligibleTopicsCount: number;
  queuedAt: string;
}> {
  const db = getAdminDb();
  const arenaConfig = await getArenaConfig();

  if (!arenaConfig.battlesEnabled || !arenaConfig.matchmakingEnabled || arenaConfig.inviteOnly) {
    throw Errors.forbidden("Open matchmaking is currently disabled by an administrator.");
  }

  const desiredParticipants = Math.min(
    arenaConfig.maxParticipantsLimit,
    Math.max(2, params.desiredParticipants ?? 2)
  );

  const unlockedMap = await getStudentUnlockedEligibleTopics(params.studentId, 1);
  let filteredTopics = Array.from(unlockedMap.values());
  if (params.subjectId) {
    filteredTopics = filteredTopics.filter((t) => t.subjectId === params.subjectId);
  }
  if (params.topicId) {
    filteredTopics = filteredTopics.filter((t) => t.id === params.topicId);
  }

  if (filteredTopics.length === 0) {
    throw Errors.topicLocked(
      "No unlocked battle-eligible topics match your filter. Unlock a topic first or clear the filter."
    );
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const myTelemetry = await buildParticipantTelemetry(params.studentId, false, arenaConfig, nowIso);
  const myTopicIds = filteredTopics.map((t) => t.id);

  // Check if student already has an active non-expired matched ticket
  const myTicketRef = db.collection("matchmaking_queue").doc(params.studentId);
  const existingSnap = await myTicketRef.get();
  if (existingSnap.exists) {
    const ex = existingSnap.data()!;
    if (
      ex.status === "matched" &&
      ex.matched_battle_id &&
      Date.parse(String(ex.updated_at ?? nowIso)) > nowMs - 20_000
    ) {
      const bSnap = await db
        .collection("battle_live_states")
        .doc(String(ex.matched_battle_id))
        .get();
      if (
        bSnap.exists &&
        (bSnap.data()?.status === "countdown" || bSnap.data()?.status === "active")
      ) {
        return {
          status: "matched",
          battleId: String(ex.matched_battle_id),
          eligibleTopicsCount: myTopicIds.length,
          queuedAt: String(ex.queued_at ?? nowIso),
        };
      }
    }
  }

  await myTicketRef.set({
    student_id: params.studentId,
    global_rating: myTelemetry.rating,
    unlocked_topic_ids: myTopicIds,
    subject_id: params.subjectId ?? null,
    topic_id: params.topicId ?? null,
    desired_participants: desiredParticipants,
    status: "searching",
    matched_battle_id: null,
    queued_at: nowIso,
    updated_at: nowIso,
    expires_at: new Date(nowMs + MATCHMAKING_TICKET_TTL_MS).toISOString(),
  });

  // Attempt immediate atomic match with waiting compatible students
  const searchingSnap = await db
    .collection("matchmaking_queue")
    .where("status", "==", "searching")
    .get();

  const candidates = searchingSnap.docs
    .filter((d) => d.id !== params.studentId)
    .map((d) => d.data())
    .filter((d) => Date.parse(String(d.expires_at ?? "")) > nowMs)
    .sort(
      (a, b) =>
        Math.abs(Number(a.global_rating ?? 1200) - myTelemetry.rating) -
        Math.abs(Number(b.global_rating ?? 1200) - myTelemetry.rating)
    );

  const selectedPeerIds: string[] = [];
  let runningTopicSet: ReadonlySet<string> = new Set(myTopicIds);

  for (const cand of candidates) {
    if (selectedPeerIds.length + 1 >= desiredParticipants) break;
    const candUid = String(cand.student_id);
    const candRating = Number(cand.global_rating ?? arenaConfig.initialRating);
    const waitSeconds = Math.max(
      0,
      (nowMs - Date.parse(String(cand.queued_at ?? nowIso))) / 1000
    );
    const eloWindow = 250 + Math.min(550, waitSeconds * 15);
    if (Math.abs(candRating - myTelemetry.rating) > eloWindow) continue;

    const candTopics = new Set(
      Array.isArray(cand.unlocked_topic_ids) ? (cand.unlocked_topic_ids as string[]) : []
    );
    const nextMutual = intersectUnlockedTopicSets([runningTopicSet, candTopics]);
    if (nextMutual.length === 0) continue;

    selectedPeerIds.push(candUid);
    runningTopicSet = new Set(nextMutual);
  }

  if (selectedPeerIds.length === 0) {
    return {
      status: "searching",
      battleId: null,
      eligibleTopicsCount: myTopicIds.length,
      queuedAt: nowIso,
    };
  }

  const mutualIds = Array.from(runningTopicSet);
  const chosenTopicId = mutualIds[crypto.randomInt(0, mutualIds.length)]!;
  const chosenTopic = unlockedMap.get(chosenTopicId)!;
  const allGroupIds = [params.studentId, ...selectedPeerIds];

  // Verify fresh server-side unlock eligibility for all matched peers before creating battle
  const peerUnlockMaps = await Promise.all(
    selectedPeerIds.map((uid) => getStudentUnlockedEligibleTopics(uid, 1))
  );
  if (peerUnlockMaps.some((m) => !m.has(chosenTopicId))) {
    return {
      status: "searching",
      battleId: null,
      eligibleTopicsCount: myTopicIds.length,
      queuedAt: nowIso,
    };
  }

  const [questionSnapshot, ...peerTelemetries] = await Promise.all([
    selectBattleQuestionSnapshot(chosenTopicId, arenaConfig.defaultQuestionCount, arenaConfig),
    ...selectedPeerIds.map((uid) => buildParticipantTelemetry(uid, false, arenaConfig, nowIso)),
  ]);

  const participantsMap: Record<string, LiveParticipantTelemetry> = {
    [params.studentId]: { ...myTelemetry, isHost: true },
  };
  selectedPeerIds.forEach((uid, idx) => {
    participantsMap[uid] = peerTelemetries[idx]!;
  });

  const matchedBattleId = await db.runTransaction(async (tx) => {
    const ticketRefs = allGroupIds.map((uid) => db.collection("matchmaking_queue").doc(uid));
    const ticketSnaps = await Promise.all(ticketRefs.map((r) => tx.get(r)));

    // Ensure every student is still actively searching (prevents race double-matching)
    for (const snap of ticketSnaps) {
      if (!snap.exists || snap.data()?.status !== "searching") {
        return null;
      }
    }

    const battleRef = db.collection("battle_challenges").doc();
    const bId = battleRef.id;
    const matchNowMs = Date.now();
    const matchNowIso = new Date(matchNowMs).toISOString();
    const battleStartsAt = new Date(matchNowMs + BATTLE_COUNTDOWN_MS).toISOString();
    const battleEndsAt = new Date(
      matchNowMs + BATTLE_COUNTDOWN_MS + arenaConfig.defaultDurationSeconds * 1000
    ).toISOString();

    const liveState: BattleLiveStateDoc = {
      battle_id: bId,
      mode: "matchmaking",
      status: "countdown",
      host_id: params.studentId,
      subject_id: chosenTopic.subjectId,
      subject_title: chosenTopic.subjectTitle,
      topic_id: chosenTopic.id,
      topic_title: chosenTopic.title,
      question_count: questionSnapshot.length,
      duration_seconds: arenaConfig.defaultDurationSeconds,
      max_participants: allGroupIds.length,
      allow_answer_modification: arenaConfig.allowAnswerModification,
      participant_ids: allGroupIds,
      invited_ids: [],
      countdown_starts_at: matchNowIso,
      battle_starts_at: battleStartsAt,
      battle_ends_at: battleEndsAt,
      participants: participantsMap,
      updated_at: matchNowIso,
    };

    tx.set(battleRef, {
      ...liveState,
      question_snapshot: questionSnapshot,
      difficulty_filter: arenaConfig.difficultyFilter,
      suspicious_flag: null,
      created_at: matchNowIso,
      expires_at: battleEndsAt,
    });
    tx.set(db.collection("battle_live_states").doc(bId), liveState);

    for (const uid of allGroupIds) {
      tx.set(db.collection("battle_participants").doc(`${bId}__${uid}`), {
        battle_id: bId,
        student_id: uid,
        is_host: uid === params.studentId,
        joined_at: matchNowIso,
        submitted_count: 0,
        correct_count: 0,
        total_response_ms: 0,
        completion_time_ms: 0,
        last_answered_at: null,
        finished_at: null,
      });
    }

    for (const ref of ticketRefs) {
      tx.set(
        ref,
        {
          status: "matched",
          matched_battle_id: bId,
          updated_at: matchNowIso,
        },
        { merge: true }
      );
    }

    return bId;
  });

  return {
    status: matchedBattleId ? "matched" : "searching",
    battleId: matchedBattleId,
    eligibleTopicsCount: myTopicIds.length,
    queuedAt: nowIso,
  };
}

export async function getMatchmakingStatus(studentId: string): Promise<{
  status: "idle" | "searching" | "matched";
  battleId: string | null;
  queuedAt: string | null;
}> {
  const db = getAdminDb();
  const snap = await db.collection("matchmaking_queue").doc(studentId).get();
  if (!snap.exists) {
    return { status: "idle", battleId: null, queuedAt: null };
  }
  const data = snap.data()!;
  if (data.status === "matched" && data.matched_battle_id) {
    return {
      status: "matched",
      battleId: String(data.matched_battle_id),
      queuedAt: String(data.queued_at ?? ""),
    };
  }
  if (data.status === "searching" && Date.parse(String(data.expires_at ?? "")) > Date.now()) {
    return {
      status: "searching",
      battleId: null,
      queuedAt: String(data.queued_at ?? ""),
    };
  }
  return { status: "idle", battleId: null, queuedAt: null };
}

export async function leaveMatchmakingQueue(studentId: string): Promise<{ ok: true }> {
  await getAdminDb().collection("matchmaking_queue").doc(studentId).delete().catch(() => {});
  return { ok: true };
}

/**
 * Idempotent Server-Authoritative Battle Finalization Transaction.
 * Ranks 2..N participants, applies Multi-Player Elo across Global, Subject, and Topic scopes,
 * updates Weekly & Monthly period stats, appends rating history, awards badges, and invalidates snapshots.
 */
export async function finalizeBattleTransaction(
  battleId: string
): Promise<BattleResultSummary | null> {
  const db = getAdminDb();
  const arenaConfig = await getArenaConfig();
  const now = new Date();
  const nowIso = now.toISOString();
  const dayBucket = nowIso.slice(0, 10);
  const { weekKey, monthKey } = computeCurrentPeriodKeys(now);

  const txOutcome = await db.runTransaction(async (tx) => {
    const challengeRef = db.collection("battle_challenges").doc(battleId);
    const liveRef = db.collection("battle_live_states").doc(battleId);
    const resultRef = db.collection("battle_results").doc(battleId);

    const [challengeSnap, liveSnap, resultSnap] = await Promise.all([
      tx.get(challengeRef),
      tx.get(liveRef),
      tx.get(resultRef),
    ]);

    if (!challengeSnap.exists) {
      throw Errors.notFound("Battle not found.");
    }

    if (resultSnap.exists) {
      return {
        alreadyFinalized: true,
        summary: resultSnap.data() as BattleResultSummary,
        winStreaksByUid: new Map<string, { wins: number; streak: number }>(),
      };
    }

    const challenge = challengeSnap.data()!;
    if (challenge.status === "cancelled_by_admin" || challenge.status === "declined") {
      return null;
    }

    const participantIds = ((challenge.participant_ids as string[]) ?? []).slice();
    const subjectId = String(challenge.subject_id);
    const subjectTitle = String(challenge.subject_title ?? "Subject");
    const topicId = String(challenge.topic_id);
    const topicTitle = String(challenge.topic_title ?? "Topic");
    const questionCount = Number(challenge.question_count ?? 1);
    const durationSeconds = Number(challenge.duration_seconds ?? 300);
    const mode = (challenge.mode ?? "direct") as BattleMode;
    const battleStartsAt = (challenge.battle_starts_at as string | null) ?? null;
    const startMs = battleStartsAt ? Date.parse(battleStartsAt) : now.getTime();
    const live = (liveSnap.data() as BattleLiveStateDoc | undefined) ?? null;

    // Point-read all participant docs, ratings, profiles, period stats, and anti-boost daily pair counter
    const rematchGroupKey = `${[...participantIds].sort().join("_")}__${dayBucket}`;
    const pairCountRef = db.collection("battle_pair_daily_counts").doc(rematchGroupKey);

    const scopes = [
      { type: "global" as const, id: null, key: "global__all" },
      { type: "subject" as const, id: subjectId, key: `subject__${subjectId}` },
      { type: "topic" as const, id: topicId, key: `topic__${topicId}` },
    ];

    const perUserReads = await Promise.all(
      participantIds.map(async (uid) => {
        const [
          partSnap,
          compSnap,
          globalRSnap,
          subjectRSnap,
          topicRSnap,
          wGlobalSnap,
          wSubjectSnap,
          wTopicSnap,
          mGlobalSnap,
          mSubjectSnap,
          mTopicSnap,
        ] = await Promise.all([
          tx.get(db.collection("battle_participants").doc(`${battleId}__${uid}`)),
          tx.get(db.collection("competitive_profiles").doc(uid)),
          tx.get(db.collection("competitive_ratings").doc(`${uid}__global__all`)),
          tx.get(db.collection("competitive_ratings").doc(`${uid}__subject__${subjectId}`)),
          tx.get(db.collection("competitive_ratings").doc(`${uid}__topic__${topicId}`)),
          tx.get(
            db.collection("competitive_period_stats").doc(`${weekKey}__global__all__${uid}`)
          ),
          tx.get(
            db
              .collection("competitive_period_stats")
              .doc(`${weekKey}__subject__${subjectId}__${uid}`)
          ),
          tx.get(
            db
              .collection("competitive_period_stats")
              .doc(`${weekKey}__topic__${topicId}__${uid}`)
          ),
          tx.get(
            db.collection("competitive_period_stats").doc(`${monthKey}__global__all__${uid}`)
          ),
          tx.get(
            db
              .collection("competitive_period_stats")
              .doc(`${monthKey}__subject__${subjectId}__${uid}`)
          ),
          tx.get(
            db
              .collection("competitive_period_stats")
              .doc(`${monthKey}__topic__${topicId}__${uid}`)
          ),
        ]);

        return {
          uid,
          partSnap,
          compSnap,
          ratingSnaps: [globalRSnap, subjectRSnap, topicRSnap],
          weekSnaps: [wGlobalSnap, wSubjectSnap, wTopicSnap],
          monthSnaps: [mGlobalSnap, mSubjectSnap, mTopicSnap],
        };
      })
    );

    const pairCountSnap = await tx.get(pairCountRef);

    // Build raw participant performance metrics
    const rawMetrics: RawBattleParticipantMetrics[] = perUserReads.map(({ uid, partSnap }) => {
      const pData = partSnap.data() ?? {};
      const submittedCount = Number(pData.submitted_count ?? 0);
      const correctCount = Number(pData.correct_count ?? 0);
      const totalResponseMs = Number(pData.total_response_ms ?? 0);
      const finishedAt = (pData.finished_at as string | null) ?? null;

      const completionTimeMs = finishedAt
        ? Math.max(
            100,
            Number(pData.completion_time_ms ?? 0) || Date.parse(finishedAt) - startMs
          )
        : durationSeconds * 1000;

      return {
        uid,
        submittedCount,
        correctCount,
        totalQuestions: questionCount,
        totalResponseMs,
        completionTimeMs,
      };
    });

    const totalSubmittedAcrossAll = rawMetrics.reduce((acc, m) => acc + m.submittedCount, 0);

    // Double-abandonment / insufficient participants -> Void match with 0 rating impact
    if (participantIds.length < 2 || totalSubmittedAcrossAll === 0) {
      const voidStandings: BattleParticipantStanding[] = rawMetrics.map((m, i) => {
        const tele = live?.participants?.[m.uid];
        const rBefore = Number(
          perUserReads[i]?.ratingSnaps[0]?.data()?.rating ?? arenaConfig.initialRating
        );
        return {
          uid: m.uid,
          displayName: tele?.displayName ?? "Student",
          avatarUrl: tele?.avatarUrl ?? null,
          academicLevel: tele?.academicLevel ?? 1,
          academicTitle: tele?.academicTitle ?? "Rookie",
          placement: 1,
          isWinner: false,
          isTiedForFirst: true,
          submittedCount: 0,
          correctCount: 0,
          incorrectCount: 0,
          totalQuestions: questionCount,
          accuracyPercentage: 0,
          avgResponseTimeMs: 0,
          completionTimeMs: durationSeconds * 1000,
          ratingBefore: rBefore,
          ratingAfter: rBefore,
          ratingDelta: 0,
          subjectRatingDelta: 0,
          topicRatingDelta: 0,
          earnedAchievements: [],
        };
      });

      const voidSummary: BattleResultSummary = {
        battleId,
        mode,
        status: "expired_void",
        subjectId,
        subjectTitle,
        topicId,
        topicTitle,
        questionCount,
        durationSeconds,
        participantCount: participantIds.length,
        winnerIds: [],
        isDraw: true,
        winReason: "void",
        standings: voidStandings,
        startedAt: battleStartsAt,
        finalizedAt: nowIso,
        voidReason: "No answers were submitted before the battle expired. Ratings unchanged.",
      };

      tx.set(challengeRef, { status: "expired_void", updated_at: nowIso }, { merge: true });
      if (live) {
        tx.set(liveRef, { ...live, status: "expired_void", updated_at: nowIso });
      }
      tx.set(resultRef, { ...voidSummary, participant_ids: participantIds });

      return {
        alreadyFinalized: false,
        summary: voidSummary,
        winStreaksByUid: new Map<string, { wins: number; streak: number }>(),
      };
    }

    const ranking = rankBattleParticipants(rawMetrics);
    const outcomeByUid = new Map(ranking.ranked.map((r) => [r.uid, r]));

    // Anti-boosting damping check
    const priorGroupMatchesToday = Number(pairCountSnap.data()?.count ?? 0);
    const rapidZeroThrow = ranking.ranked.some(
      (r) =>
        r.placement > 1 &&
        r.correctCount === 0 &&
        r.submittedCount >= questionCount &&
        r.completionTimeMs < 8_000
    );
    const dampingFactor =
      priorGroupMatchesToday >= arenaConfig.maxRatedRematchesPer24h ? 0 : 1;

    // Compute Multi-Player Elo deltas independently across Global, Subject, and Topic
    const deltasByScope = scopes.map((_, scopeIdx) => {
      const eloInputs: MultiplayerEloInput[] = perUserReads.map((u) => {
        const rSnap = u.ratingSnaps[scopeIdx]!;
        const rData = rSnap.data();
        return {
          uid: u.uid,
          rating: Number(rData?.rating ?? arenaConfig.initialRating),
          battlesCompleted: Number(rData?.battles_count ?? 0),
          placement: outcomeByUid.get(u.uid)!.placement,
        };
      });
      return computeMultiplayerEloDeltas(eloInputs, arenaConfig, dampingFactor);
    });

    const globalDeltas = deltasByScope[0]!;
    const subjectDeltas = deltasByScope[1]!;
    const topicDeltas = deltasByScope[2]!;

    const winStreaksByUid = new Map<string, { wins: number; streak: number }>();

    // Apply rating, period stat, profile, and history updates for each participant
    for (const u of perUserReads) {
      const outcome = outcomeByUid.get(u.uid)!;
      const isWin = outcome.isWinner;
      const isDraw = outcome.isTiedForFirst;
      const isLoss = !isWin && !isDraw;
      const tele = live?.participants?.[u.uid];

      scopes.forEach((sc, scopeIdx) => {
        const rSnap = u.ratingSnaps[scopeIdx]!;
        const prev = rSnap.data() ?? {};
        const deltaInfo = deltasByScope[scopeIdx]!.get(u.uid)!;
        const nextBattles = Number(prev.battles_count ?? 0) + 1;
        const nextWins = Number(prev.wins ?? 0) + (isWin ? 1 : 0);
        const nextLosses = Number(prev.losses ?? 0) + (isLoss ? 1 : 0);
        const nextDraws = Number(prev.draws ?? 0) + (isDraw ? 1 : 0);
        const nextAccSum = Number(prev.accuracy_sum ?? 0) + outcome.accuracyPercentage;

        tx.set(
          db.collection("competitive_ratings").doc(`${u.uid}__${sc.key}`),
          {
            student_id: u.uid,
            scope_type: sc.type,
            scope_id: sc.id,
            scope_key: sc.key,
            rating: deltaInfo.after,
            provisional: nextBattles < arenaConfig.provisionalBattlesCount,
            battles_count: nextBattles,
            wins: nextWins,
            losses: nextLosses,
            draws: nextDraws,
            accuracy_sum: Math.round(nextAccSum * 100) / 100,
            last_battle_id: battleId,
            last_battle_at: nowIso,
            updated_at: nowIso,
          },
          { merge: true }
        );

        // Weekly & Monthly period stats
        const periodPairs = [
          { bucket: weekKey, snap: u.weekSnaps[scopeIdx]! },
          { bucket: monthKey, snap: u.monthSnaps[scopeIdx]! },
        ];
        for (const pp of periodPairs) {
          const pPrev = pp.snap.data() ?? {};
          const periodScopeKey = `${pp.bucket}__${sc.key}`;
          tx.set(
            db.collection("competitive_period_stats").doc(`${periodScopeKey}__${u.uid}`),
            {
              student_id: u.uid,
              period_bucket: pp.bucket,
              scope_key: sc.key,
              period_scope_key: periodScopeKey,
              current_rating: deltaInfo.after,
              rating_delta: Number(pPrev.rating_delta ?? 0) + deltaInfo.delta,
              battles: Number(pPrev.battles ?? 0) + 1,
              wins: Number(pPrev.wins ?? 0) + (isWin ? 1 : 0),
              losses: Number(pPrev.losses ?? 0) + (isLoss ? 1 : 0),
              draws: Number(pPrev.draws ?? 0) + (isDraw ? 1 : 0),
              updated_at: nowIso,
            },
            { merge: true }
          );
        }
      });

      const compPrev = u.compSnap.data() ?? {};
      const prevTotalBattles = Number(compPrev.total_battles ?? 0);
      const nextTotalBattles = prevTotalBattles + 1;
      const nextWins = Number(compPrev.wins ?? 0) + (isWin ? 1 : 0);
      const nextLosses = Number(compPrev.losses ?? 0) + (isLoss ? 1 : 0);
      const nextDraws = Number(compPrev.draws ?? 0) + (isDraw ? 1 : 0);
      const prevStreak = Number(compPrev.current_win_streak ?? 0);
      const nextStreak = isWin ? prevStreak + 1 : isDraw ? prevStreak : 0;
      const bestStreak = Math.max(Number(compPrev.best_win_streak ?? 0), nextStreak);

      const prevAvgAcc = Number(compPrev.avg_accuracy ?? 0);
      const nextAvgAcc =
        Math.round(
          ((prevAvgAcc * prevTotalBattles + outcome.accuracyPercentage) / nextTotalBattles) *
            100
        ) / 100;

      const prevAvgResp = Number(compPrev.avg_response_ms ?? 0);
      const nextAvgResp = Math.round(
        (prevAvgResp * prevTotalBattles + outcome.avgResponseTimeMs) / nextTotalBattles
      );

      const gDelta = globalDeltas.get(u.uid)!;
      const sDelta = subjectDeltas.get(u.uid)!;
      const tDelta = topicDeltas.get(u.uid)!;

      winStreaksByUid.set(u.uid, { wins: nextWins, streak: nextStreak });

      tx.set(
        db.collection("competitive_profiles").doc(u.uid),
        {
          student_id: u.uid,
          display_name: tele?.displayName ?? compPrev.display_name ?? "Student",
          avatar_url: tele?.avatarUrl ?? compPrev.avatar_url ?? null,
          academic_level: tele?.academicLevel ?? compPrev.academic_level ?? 1,
          academic_title: tele?.academicTitle ?? compPrev.academic_title ?? "Rookie",
          global_rating: gDelta.after,
          global_provisional: nextTotalBattles < arenaConfig.provisionalBattlesCount,
          total_battles: nextTotalBattles,
          wins: nextWins,
          losses: nextLosses,
          draws: nextDraws,
          current_win_streak: nextStreak,
          best_win_streak: bestStreak,
          avg_accuracy: nextAvgAcc,
          avg_response_ms: nextAvgResp,
          updated_at: nowIso,
        },
        { merge: true }
      );

      tx.set(db.collection("rating_history").doc(`${battleId}__${u.uid}`), {
        battle_id: battleId,
        student_id: u.uid,
        subject_id: subjectId,
        topic_id: topicId,
        placement: outcome.placement,
        global_rating_before: gDelta.before,
        global_rating: gDelta.after,
        global_delta: gDelta.delta,
        subject_rating_before: sDelta.before,
        subject_rating: sDelta.after,
        subject_delta: sDelta.delta,
        topic_rating_before: tDelta.before,
        topic_rating: tDelta.after,
        topic_delta: tDelta.delta,
        accuracy: outcome.accuracyPercentage,
        avg_response_ms: outcome.avgResponseTimeMs,
        recorded_at: nowIso,
      });
    }

    tx.set(
      pairCountRef,
      {
        group_key: rematchGroupKey,
        day_bucket: dayBucket,
        count: priorGroupMatchesToday + 1,
        updated_at: nowIso,
      },
      { merge: true }
    );

    const standings: BattleParticipantStanding[] = ranking.ranked.map((r) => {
      const tele = live?.participants?.[r.uid];
      const gDelta = globalDeltas.get(r.uid)!;
      const sDelta = subjectDeltas.get(r.uid)!;
      const tDelta = topicDeltas.get(r.uid)!;
      return {
        uid: r.uid,
        displayName: tele?.displayName ?? "Student",
        avatarUrl: tele?.avatarUrl ?? null,
        academicLevel: tele?.academicLevel ?? 1,
        academicTitle: tele?.academicTitle ?? "Rookie",
        placement: r.placement,
        isWinner: r.isWinner,
        isTiedForFirst: r.isTiedForFirst,
        submittedCount: r.submittedCount,
        correctCount: r.correctCount,
        incorrectCount: r.incorrectCount,
        totalQuestions: r.totalQuestions,
        accuracyPercentage: r.accuracyPercentage,
        avgResponseTimeMs: r.avgResponseTimeMs,
        completionTimeMs: r.completionTimeMs,
        ratingBefore: gDelta.before,
        ratingAfter: gDelta.after,
        ratingDelta: gDelta.delta,
        subjectRatingDelta: sDelta.delta,
        topicRatingDelta: tDelta.delta,
        earnedAchievements: [],
      };
    });

    const summary: BattleResultSummary = {
      battleId,
      mode,
      status: "completed",
      subjectId,
      subjectTitle,
      topicId,
      topicTitle,
      questionCount,
      durationSeconds,
      participantCount: participantIds.length,
      winnerIds: ranking.winnerIds,
      isDraw: ranking.isDraw,
      winReason: ranking.winReason,
      standings,
      startedAt: battleStartsAt,
      finalizedAt: nowIso,
      voidReason:
        dampingFactor === 0
          ? "Daily rated rematch cap reached for this participant group (0 rating delta)."
          : null,
    };

    tx.set(
      challengeRef,
      {
        status: "completed",
        suspicious_flag: rapidZeroThrow
          ? "rapid_zero_score_forfeit"
          : dampingFactor === 0
            ? "daily_rematch_cap_damped"
            : null,
        finalized_at: nowIso,
        updated_at: nowIso,
      },
      { merge: true }
    );
    if (live) {
      tx.set(liveRef, { ...live, status: "completed", updated_at: nowIso });
    }
    tx.set(resultRef, { ...summary, participant_ids: participantIds });

    return {
      alreadyFinalized: false,
      summary,
      winStreaksByUid,
    };
  });

  if (!txOutcome) return null;
  if (txOutcome.alreadyFinalized || txOutcome.summary.status !== "completed") {
    return txOutcome.summary;
  }

  // Evaluate verified achievements outside transaction and attach newly earned badge codes
  let anyBadgeEarned = false;
  const updatedStandings = await Promise.all(
    txOutcome.summary.standings.map(async (st) => {
      const streakInfo = txOutcome.winStreaksByUid.get(st.uid);
      const earned = await evaluateAndAwardAchievements({
        studentId: st.uid,
        totalWins: streakInfo?.wins ?? 0,
        currentWinStreak: streakInfo?.streak ?? 0,
        battleAccuracy: st.accuracyPercentage,
        battleAvgResponseMs: st.avgResponseTimeMs,
        battleId,
      });
      if (earned.length > 0) anyBadgeEarned = true;
      return { ...st, earnedAchievements: earned };
    })
  );

  const finalSummary: BattleResultSummary = anyBadgeEarned
    ? { ...txOutcome.summary, standings: updatedStandings }
    : txOutcome.summary;

  if (anyBadgeEarned) {
    await db
      .collection("battle_results")
      .doc(battleId)
      .set({ standings: updatedStandings }, { merge: true });
  }

  await invalidateLeaderboardSnapshots(
    txOutcome.summary.subjectId,
    txOutcome.summary.topicId
  );

  return finalSummary;
}

/**
 * Fetches live battle play state for an authorized participant.
 * Never exposes answer keys, private explanations, or opponents' selected answers/correctness.
 */
export async function getBattlePlayState(
  battleId: string,
  studentId: string,
  callerRole: "student" | "admin" = "student"
): Promise<ActiveBattlePlayPayload> {
  const db = getAdminDb();
  const [challengeSnap, liveSnap] = await Promise.all([
    db.collection("battle_challenges").doc(battleId).get(),
    db.collection("battle_live_states").doc(battleId).get(),
  ]);

  if (!challengeSnap.exists || !liveSnap.exists) {
    throw Errors.notFound("Battle not found.");
  }

  const challenge = challengeSnap.data()!;
  let liveState = liveSnap.data() as BattleLiveStateDoc;
  const participantIds = (challenge.participant_ids as string[]) ?? [];
  const invitedIds = (challenge.invited_ids as string[]) ?? [];

  if (
    callerRole !== "admin" &&
    !participantIds.includes(studentId) &&
    !invitedIds.includes(studentId)
  ) {
    throw Errors.forbidden("You do not have access to this battle.");
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const startsMs = liveState.battle_starts_at ? Date.parse(liveState.battle_starts_at) : null;
  const endsMs = liveState.battle_ends_at ? Date.parse(liveState.battle_ends_at) : null;

  // Server-authoritative timer transitions
  if (
    (liveState.status === "countdown" || liveState.status === "active") &&
    endsMs !== null &&
    nowMs >= endsMs
  ) {
    await finalizeBattleTransaction(battleId);
    const refreshedLive = await db.collection("battle_live_states").doc(battleId).get();
    if (refreshedLive.exists) {
      liveState = refreshedLive.data() as BattleLiveStateDoc;
    }
  } else if (liveState.status === "countdown" && startsMs !== null && nowMs >= startsMs) {
    liveState = { ...liveState, status: "active", updated_at: nowIso };
    await Promise.all([
      db
        .collection("battle_challenges")
        .doc(battleId)
        .set({ status: "active", updated_at: nowIso }, { merge: true }),
      db.collection("battle_live_states").doc(battleId).set(liveState),
    ]);
  }

  const questionSnapshot = (challenge.question_snapshot as string[]) ?? [];
  const canRevealQuestions =
    participantIds.includes(studentId) &&
    (liveState.status === "active" ||
      liveState.status === "completed" ||
      liveState.status === "expired_void" ||
      (liveState.status === "countdown" && startsMs !== null && nowMs >= startsMs - 500));

  const [questions, subSnaps, resultSnap] = await Promise.all([
    canRevealQuestions ? fetchSanitizedQuestionsByIds(questionSnapshot) : Promise.resolve([]),
    participantIds.includes(studentId)
      ? Promise.all(
          questionSnapshot.map((qid) =>
            db.collection("battle_submissions").doc(`${battleId}__${studentId}__${qid}`).get()
          )
        )
      : Promise.resolve([]),
    liveState.status === "completed" ||
    liveState.status === "expired_void" ||
    liveState.status === "cancelled_by_admin"
      ? db.collection("battle_results").doc(battleId).get()
      : Promise.resolve(null),
  ]);

  const mySubmittedQuestionIds = subSnaps
    .filter((s) => s.exists)
    .map((s) => String(s.data()!.question_id));

  const result = resultSnap && resultSnap.exists ? (resultSnap.data() as BattleResultSummary) : null;
  const myStanding = result?.standings.find((s) => s.uid === studentId);

  return {
    serverNow: nowIso,
    liveState,
    questions,
    mySubmittedQuestionIds,
    // Do NOT reveal per-question correctness during active battle play (Fairness Rule, Section 3)
    myCorrectCount: result ? (myStanding?.correctCount ?? 0) : 0,
    mySubmittedCount: mySubmittedQuestionIds.length,
    result,
  };
}

/**
 * Server-authoritative live battle answer submission.
 * Enforces synchronized timer bounds, prevents unauthorized answer modification,
 * guarantees duplicate idempotency, updates opponent-safe telemetry, and triggers
 * immediate finalization once all participants complete their questions.
 */
export async function submitBattleAnswer(params: {
  battleId: string;
  studentId: string;
  questionId: string;
  answer: SubmittedAnswerPayload;
  idempotencyKey?: string;
}): Promise<{
  recorded: true;
  alreadyRecorded: boolean;
  submittedCount: number;
  totalQuestions: number;
  finished: boolean;
  battleCompleted: boolean;
  result: BattleResultSummary | null;
}> {
  const db = getAdminDb();

  // Grade against private accepted_answers server-side
  const ansSnap = await db
    .collection("accepted_answers")
    .where("question_id", "==", params.questionId)
    .get();

  const acceptedRows: AcceptedAnswerRecord[] = ansSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      correct_option_id: (data.correct_option_id as string | null) ?? null,
      answer_text: (data.answer_text as string | null) ?? null,
      case_sensitive: Boolean(data.case_sensitive),
      trim_whitespace: data.trim_whitespace !== false,
      collapse_whitespace: data.collapse_whitespace !== false,
      numeric_value: (data.numeric_value as number | string | null) ?? null,
      numeric_tolerance: (data.numeric_tolerance as number | string | null) ?? 0,
      tolerance_type: (data.tolerance_type as "absolute" | "percentage") ?? "absolute",
      expected_unit: (data.expected_unit as string | null) ?? null,
      unit_required: Boolean(data.unit_required),
    };
  });

  const isCorrect = verifySubmittedAnswer(params.answer, acceptedRows);
  const serializedAnswer = JSON.stringify(params.answer);

  const txStep = await db.runTransaction(async (tx) => {
    const challengeRef = db.collection("battle_challenges").doc(params.battleId);
    const liveRef = db.collection("battle_live_states").doc(params.battleId);
    const myPartRef = db
      .collection("battle_participants")
      .doc(`${params.battleId}__${params.studentId}`);

    const [challengeSnap, liveSnap, myPartSnap] = await Promise.all([
      tx.get(challengeRef),
      tx.get(liveRef),
      tx.get(myPartRef),
    ]);

    if (!challengeSnap.exists || !liveSnap.exists) {
      throw Errors.notFound("Battle not found.");
    }

    const challenge = challengeSnap.data()!;
    const live = liveSnap.data() as BattleLiveStateDoc;
    const participantIds = (challenge.participant_ids as string[]) ?? [];

    if (!participantIds.includes(params.studentId) || !myPartSnap.exists) {
      throw Errors.forbidden("You are not a participant in this battle.");
    }

    const questionSnapshot = (challenge.question_snapshot as string[]) ?? [];
    if (!questionSnapshot.includes(params.questionId)) {
      throw Errors.unprocessable(
        "Question does not belong to this battle.",
        "QUESTION_NOT_IN_ATTEMPT"
      );
    }

    if (
      challenge.status !== "countdown" &&
      challenge.status !== "active"
    ) {
      throw Errors.conflict("This battle is no longer accepting submissions.");
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const startsMs = challenge.battle_starts_at ? Date.parse(String(challenge.battle_starts_at)) : 0;
    const endsMs = challenge.battle_ends_at ? Date.parse(String(challenge.battle_ends_at)) : 0;

    if (!startsMs || nowMs < startsMs - 500) {
      throw Errors.unprocessable("Battle countdown has not finished yet.");
    }

    if (!endsMs || nowMs > endsMs + SUBMISSION_GRACE_MS) {
      throw Errors.unprocessable("Battle timer has expired. Late submissions are rejected.");
    }

    // Read all of caller's submission docs + all peers' participant docs via point reads
    const subRefs = questionSnapshot.map((qid) =>
      db.collection("battle_submissions").doc(`${params.battleId}__${params.studentId}__${qid}`)
    );
    const peerIds = participantIds.filter((id) => id !== params.studentId);
    const peerPartRefs = peerIds.map((uid) =>
      db.collection("battle_participants").doc(`${params.battleId}__${uid}`)
    );

    const [subSnaps, peerPartSnaps] = await Promise.all([
      Promise.all(subRefs.map((r) => tx.get(r))),
      Promise.all(peerPartRefs.map((r) => tx.get(r))),
    ]);

    const targetIdx = questionSnapshot.indexOf(params.questionId);
    const existingSubSnap = subSnaps[targetIdx]!;
    const myPart = myPartSnap.data()!;
    const allowMod = Boolean(challenge.allow_answer_modification);

    if (existingSubSnap.exists) {
      const exData = existingSubSnap.data()!;
      const sameKey =
        Boolean(params.idempotencyKey) && exData.idempotency_key === params.idempotencyKey;
      const samePayload = exData.serialized_answer === serializedAnswer;

      if (!allowMod) {
        if (sameKey || samePayload) {
          const prevSubmitted = Number(myPart.submitted_count ?? 0);
          return {
            alreadyRecorded: true,
            submittedCount: prevSubmitted,
            totalQuestions: questionSnapshot.length,
            finished: Boolean(myPart.finished_at),
            allParticipantsFinished: false,
          };
        }
        throw Errors.conflict(
          "Modifying previously submitted answers is disabled for this battle."
        );
      }

      if (myPart.finished_at) {
        throw Errors.conflict("You have already completed all battle questions.");
      }
    }

    const lastAnchorMs = myPart.last_answered_at
      ? Math.max(startsMs, Date.parse(String(myPart.last_answered_at)))
      : startsMs;
    const responseMs = existingSubSnap.exists
      ? Number(existingSubSnap.data()!.response_ms ?? 250)
      : Math.max(100, nowMs - lastAnchorMs);

    // Compute updated totals across all questions for this participant
    let submittedCount = 0;
    let correctCount = 0;
    let totalResponseMs = 0;

    subSnaps.forEach((snap, idx) => {
      if (idx === targetIdx) {
        submittedCount += 1;
        if (isCorrect) correctCount += 1;
        totalResponseMs += responseMs;
      } else if (snap.exists) {
        submittedCount += 1;
        if (snap.data()!.is_correct) correctCount += 1;
        totalResponseMs += Number(snap.data()!.response_ms ?? 0);
      }
    });

    const isFinished = submittedCount >= questionSnapshot.length;
    const finishedAt = (myPart.finished_at as string | null) ?? (isFinished ? nowIso : null);
    const completionTimeMs = isFinished
      ? Math.max(100, Date.parse(finishedAt!) - startsMs)
      : Math.max(100, nowMs - startsMs);

    tx.set(subRefs[targetIdx]!, {
      battle_id: params.battleId,
      student_id: params.studentId,
      question_id: params.questionId,
      answer_payload: params.answer,
      serialized_answer: serializedAnswer,
      is_correct: isCorrect,
      response_ms: responseMs,
      idempotency_key: params.idempotencyKey ?? null,
      submitted_at: nowIso,
    });

    tx.set(
      myPartRef,
      {
        submitted_count: submittedCount,
        correct_count: correctCount,
        total_response_ms: totalResponseMs,
        completion_time_ms: completionTimeMs,
        last_answered_at: nowIso,
        finished_at: finishedAt,
      },
      { merge: true }
    );

    const nextParticipantsMap: Record<string, LiveParticipantTelemetry> = {
      ...(live.participants ?? {}),
      [params.studentId]: {
        ...(live.participants?.[params.studentId] as LiveParticipantTelemetry),
        answeredCount: submittedCount,
        finishedAt,
      },
    };

    tx.set(
      challengeRef,
      {
        status: "active",
        participants: nextParticipantsMap,
        updated_at: nowIso,
      },
      { merge: true }
    );
    tx.set(liveRef, {
      ...live,
      status: "active",
      participants: nextParticipantsMap,
      updated_at: nowIso,
    });

    const peersAllFinished = peerPartSnaps.every(
      (s) => s.exists && Boolean(s.data()?.finished_at)
    );
    const allParticipantsFinished = isFinished && peersAllFinished && participantIds.length >= 2;

    return {
      alreadyRecorded: false,
      submittedCount,
      totalQuestions: questionSnapshot.length,
      finished: isFinished,
      allParticipantsFinished,
    };
  });

  let finalResult: BattleResultSummary | null = null;
  if (txStep.allParticipantsFinished) {
    finalResult = await finalizeBattleTransaction(params.battleId);
  }

  return {
    recorded: true,
    alreadyRecorded: txStep.alreadyRecorded,
    submittedCount: txStep.submittedCount,
    totalQuestions: txStep.totalQuestions,
    finished: txStep.finished,
    battleCompleted: Boolean(finalResult),
    result: finalResult,
  };
}

export async function listStudentArenaOverview(studentId: string): Promise<{
  profile: Awaited<ReturnType<typeof getCompetitiveProfile>>;
  arenaConfig: ArenaPlatformConfig;
  eligibleTopics: EligibleTopicInfo[];
  incomingChallenges: BattleLiveStateDoc[];
  outgoingChallenges: BattleLiveStateDoc[];
  openLobbies: BattleLiveStateDoc[];
  activeBattles: BattleLiveStateDoc[];
  matchmaking: Awaited<ReturnType<typeof getMatchmakingStatus>>;
}> {
  const db = getAdminDb();

  const [profile, arenaConfig, eligibleTopicsMap, matchmaking, liveStatesSnap] = await Promise.all([
    getCompetitiveProfile(studentId),
    getArenaConfig(),
    getStudentUnlockedEligibleTopics(studentId, 1),
    getMatchmakingStatus(studentId),
    db.collection("battle_live_states").get(),
  ]);

  const nowMs = Date.now();
  const incomingChallenges: BattleLiveStateDoc[] = [];
  const outgoingChallenges: BattleLiveStateDoc[] = [];
  const openLobbies: BattleLiveStateDoc[] = [];
  const activeBattles: BattleLiveStateDoc[] = [];

  for (const doc of liveStatesSnap.docs) {
    const live = doc.data() as BattleLiveStateDoc;
    const isParticipant = (live.participant_ids ?? []).includes(studentId);
    const isInvited = (live.invited_ids ?? []).includes(studentId);

    if (live.status === "countdown" || live.status === "active") {
      if (isParticipant) {
        const endsMs = live.battle_ends_at ? Date.parse(live.battle_ends_at) : null;
        if (endsMs && nowMs >= endsMs + 2000) {
          await finalizeBattleTransaction(live.battle_id).catch(() => {});
        } else {
          activeBattles.push(live);
        }
      }
      continue;
    }

    if (live.status === "pending_invite" || live.status === "lobby") {
      if (isInvited && !isParticipant) {
        incomingChallenges.push(live);
      } else if (isParticipant) {
        outgoingChallenges.push(live);
      } else if (
        live.mode === "open_lobby" &&
        live.participant_ids.length < live.max_participants &&
        eligibleTopicsMap.has(live.topic_id)
      ) {
        openLobbies.push(live);
      }
    }
  }

  const byUpdatedDesc = (a: BattleLiveStateDoc, b: BattleLiveStateDoc) =>
    String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? ""));

  return {
    profile,
    arenaConfig,
    eligibleTopics: Array.from(eligibleTopicsMap.values()).sort(
      (a, b) => a.subjectTitle.localeCompare(b.subjectTitle) || a.displayOrder - b.displayOrder
    ),
    incomingChallenges: incomingChallenges.sort(byUpdatedDesc),
    outgoingChallenges: outgoingChallenges.sort(byUpdatedDesc),
    openLobbies: openLobbies.sort(byUpdatedDesc).slice(0, 20),
    activeBattles: activeBattles.sort(byUpdatedDesc),
    matchmaking,
  };
}

/**
 * Lightweight Arena summary for the student dashboard.
 * Queries only live states involving the student (single-field array-contains, no composite index).
 */
export async function getStudentDashboardArenaSummary(studentId: string): Promise<{
  profile: Awaited<ReturnType<typeof getCompetitiveProfile>>;
  activeBattleId: string | null;
  activeBattlesCount: number;
  incomingChallengesCount: number;
}> {
  const db = getAdminDb();

  const [profile, participantSnap, invitedSnap] = await Promise.all([
    getCompetitiveProfile(studentId),
    db.collection("battle_live_states").where("participant_ids", "array-contains", studentId).get(),
    db.collection("battle_live_states").where("invited_ids", "array-contains", studentId).get(),
  ]);

  const nowMs = Date.now();
  const activeBattles: BattleLiveStateDoc[] = [];

  for (const doc of participantSnap.docs) {
    const live = doc.data() as BattleLiveStateDoc;
    if (live.status === "countdown" || live.status === "active") {
      const endsMs = live.battle_ends_at ? Date.parse(live.battle_ends_at) : null;
      if (!endsMs || nowMs < endsMs + 2000) {
        activeBattles.push(live);
      }
    }
  }

  let incomingChallengesCount = 0;
  for (const doc of invitedSnap.docs) {
    const live = doc.data() as BattleLiveStateDoc;
    const isParticipant = (live.participant_ids ?? []).includes(studentId);
    if (!isParticipant && (live.status === "pending_invite" || live.status === "lobby")) {
      incomingChallengesCount++;
    }
  }

  activeBattles.sort((a, b) => String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? "")));

  return {
    profile,
    activeBattleId: activeBattles[0]?.battle_id ?? null,
    activeBattlesCount: activeBattles.length,
    incomingChallengesCount,
  };
}

export async function submitBattleReport(params: {
  battleId: string;
  reporterId: string;
  category: "question_issue" | "timer_sync" | "unsportsmanlike_abuse" | "rating_dispute";
  reason: string;
}) {
  const db = getAdminDb();
  const challengeSnap = await db.collection("battle_challenges").doc(params.battleId).get();
  if (!challengeSnap.exists) {
    throw Errors.notFound("Battle not found.");
  }
  const participantIds = (challengeSnap.data()?.participant_ids as string[]) ?? [];
  if (!participantIds.includes(params.reporterId)) {
    throw Errors.forbidden("Only battle participants can report an issue for this battle.");
  }

  const nowIso = new Date().toISOString();
  const reportRef = db.collection("battle_reports").doc();
  await reportRef.set({
    id: reportRef.id,
    battle_id: params.battleId,
    reporter_id: params.reporterId,
    category: params.category,
    reason: params.reason,
    status: "open",
    created_at: nowIso,
    resolved_at: null,
    resolved_by: null,
    resolution_note: null,
  });

  return { reportId: reportRef.id, status: "open" };
}

/**
 * Administrator Battle Moderation (Section 10):
 * - "cancel": Cancels an active, countdown, or pending battle immediately without rating changes.
 * - "void_and_revert_ratings": Marks a completed battle as voided and atomically reverses its rating deltas,
 *   preserving the original record with full audit metadata (never silently mutating history).
 * - "resolve_reports": Marks open player reports for this battle as resolved with an admin audit log.
 */
export async function adminModerateBattle(params: {
  adminId: string;
  battleId: string;
  action: "cancel" | "void_and_revert_ratings" | "resolve_reports";
  reason: string;
}) {
  const db = getAdminDb();
  const nowIso = new Date().toISOString();

  if (params.action === "resolve_reports") {
    const reportsSnap = await db
      .collection("battle_reports")
      .where("battle_id", "==", params.battleId)
      .get();
    const batch = db.batch();
    for (const doc of reportsSnap.docs) {
      batch.set(
        doc.ref,
        {
          status: "resolved",
          resolved_at: nowIso,
          resolved_by: params.adminId,
          resolution_note: params.reason,
        },
        { merge: true }
      );
    }
    await batch.commit();

    await logAdminAudit({
      adminId: params.adminId,
      action: "arena.battle.resolve_reports",
      targetType: "battle_challenges",
      targetId: params.battleId,
      details: { reason: params.reason, reportsResolved: reportsSnap.size },
    });

    return { ok: true, action: params.action };
  }

  let affectedSubjectId = "";
  let affectedTopicId = "";

  await db.runTransaction(async (tx) => {
    const challengeRef = db.collection("battle_challenges").doc(params.battleId);
    const liveRef = db.collection("battle_live_states").doc(params.battleId);
    const resultRef = db.collection("battle_results").doc(params.battleId);

    const [challengeSnap, liveSnap, resultSnap] = await Promise.all([
      tx.get(challengeRef),
      tx.get(liveRef),
      tx.get(resultRef),
    ]);

    if (!challengeSnap.exists) {
      throw Errors.notFound("Battle not found.");
    }

    const challenge = challengeSnap.data()!;
    const participantIds = (challenge.participant_ids as string[]) ?? [];
    affectedSubjectId = String(challenge.subject_id ?? "");
    affectedTopicId = String(challenge.topic_id ?? "");

    if (params.action === "cancel") {
      if (challenge.status === "completed") {
        throw Errors.conflict(
          "Battle already completed. Use 'Void & Revert Ratings' to reverse a completed match."
        );
      }

      tx.set(
        challengeRef,
        {
          status: "cancelled_by_admin",
          cancelled_by: params.adminId,
          cancelled_reason: params.reason,
          updated_at: nowIso,
        },
        { merge: true }
      );
      if (liveSnap.exists) {
        tx.set(liveRef, {
          ...(liveSnap.data() as BattleLiveStateDoc),
          status: "cancelled_by_admin",
          updated_at: nowIso,
        });
      }
      return;
    }

    // void_and_revert_ratings
    if (!resultSnap.exists || challenge.status !== "completed") {
      throw Errors.conflict("Only completed rated battles can have ratings voided and reverted.");
    }
    if (challenge.ratings_reverted_at) {
      throw Errors.conflict("Ratings for this battle have already been voided and reverted.");
    }

    const historyRefs = participantIds.map((uid) =>
      db.collection("rating_history").doc(`${params.battleId}__${uid}`)
    );
    const scopes = ["global__all", `subject__${affectedSubjectId}`, `topic__${affectedTopicId}`];

    const historySnaps = await Promise.all(historyRefs.map((r) => tx.get(r)));
    const ratingRefsByUid = await Promise.all(
      participantIds.map(async (uid) => {
        const [compSnap, gSnap, sSnap, tSnap] = await Promise.all([
          tx.get(db.collection("competitive_profiles").doc(uid)),
          ...scopes.map((sc) =>
            tx.get(db.collection("competitive_ratings").doc(`${uid}__${sc}`))
          ),
        ]);
        return { uid, compSnap, ratingSnaps: [gSnap, sSnap, tSnap] };
      })
    );

    const existingResult = resultSnap.data() as BattleResultSummary;

    participantIds.forEach((uid, idx) => {
      const hData = historySnaps[idx]?.data();
      const userDocs = ratingRefsByUid[idx]!;
      const standing = existingResult.standings.find((s) => s.uid === uid);
      if (!hData) return;

      const deltas = [
        Number(hData.global_delta ?? 0),
        Number(hData.subject_delta ?? 0),
        Number(hData.topic_delta ?? 0),
      ];

      scopes.forEach((sc, sIdx) => {
        const rSnap = userDocs.ratingSnaps[sIdx]!;
        if (!rSnap.exists) return;
        const rPrev = rSnap.data()!;
        const revertedRating = Math.max(100, Number(rPrev.rating ?? 1200) - deltas[sIdx]!);
        const revertedBattles = Math.max(0, Number(rPrev.battles_count ?? 1) - 1);
        const revertedWins = Math.max(
          0,
          Number(rPrev.wins ?? 0) - (standing?.isWinner ? 1 : 0)
        );
        const revertedDraws = Math.max(
          0,
          Number(rPrev.draws ?? 0) - (standing?.isTiedForFirst ? 1 : 0)
        );
        const revertedLosses = Math.max(
          0,
          Number(rPrev.losses ?? 0) -
            (!standing?.isWinner && !standing?.isTiedForFirst ? 1 : 0)
        );

        tx.set(
          rSnap.ref,
          {
            rating: revertedRating,
            battles_count: revertedBattles,
            wins: revertedWins,
            losses: revertedLosses,
            draws: revertedDraws,
            updated_at: nowIso,
          },
          { merge: true }
        );
      });

      if (userDocs.compSnap.exists) {
        const cPrev = userDocs.compSnap.data()!;
        const revertedRating = Math.max(
          100,
          Number(cPrev.global_rating ?? 1200) - deltas[0]!
        );
        tx.set(
          userDocs.compSnap.ref,
          {
            global_rating: revertedRating,
            total_battles: Math.max(0, Number(cPrev.total_battles ?? 1) - 1),
            wins: Math.max(0, Number(cPrev.wins ?? 0) - (standing?.isWinner ? 1 : 0)),
            draws: Math.max(
              0,
              Number(cPrev.draws ?? 0) - (standing?.isTiedForFirst ? 1 : 0)
            ),
            losses: Math.max(
              0,
              Number(cPrev.losses ?? 0) -
                (!standing?.isWinner && !standing?.isTiedForFirst ? 1 : 0)
            ),
            updated_at: nowIso,
          },
          { merge: true }
        );
      }

      tx.set(
        historyRefs[idx]!,
        {
          voided_by_admin: params.adminId,
          voided_at: nowIso,
          void_reason: params.reason,
        },
        { merge: true }
      );
    });

    tx.set(
      challengeRef,
      {
        status: "cancelled_by_admin",
        ratings_reverted_at: nowIso,
        voided_by: params.adminId,
        void_reason: params.reason,
        updated_at: nowIso,
      },
      { merge: true }
    );
    if (liveSnap.exists) {
      tx.set(liveRef, {
        ...(liveSnap.data() as BattleLiveStateDoc),
        status: "cancelled_by_admin",
        updated_at: nowIso,
      });
    }
    tx.set(
      resultRef,
      {
        status: "cancelled_by_admin",
        voidReason: `Voided by Administrator: ${params.reason}`,
        voided_by: params.adminId,
        voided_at: nowIso,
      },
      { merge: true }
    );
  });

  if (affectedSubjectId && affectedTopicId) {
    await invalidateLeaderboardSnapshots(affectedSubjectId, affectedTopicId);
  }

  await logAdminAudit({
    adminId: params.adminId,
    action: `arena.battle.${params.action}`,
    targetType: "battle_challenges",
    targetId: params.battleId,
    details: { reason: params.reason },
  });

  return { ok: true, action: params.action };
}
