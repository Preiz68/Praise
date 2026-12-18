import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import {
  getAuthorizedStudentSubjectIds,
  listSubjectsForDepartment,
  updateStudentSubjectsInCurrentDepartment,
} from "../departments/departments.service.js";

export function normalizeSubjectIds(subjectIds: readonly string[]): string[] {
  return Array.from(
    new Set(subjectIds.map((id) => id.trim()).filter((id) => id.length > 0))
  ).sort();
}

export function buildSubjectCombinationKey(subjectIds: readonly string[]): string {
  return normalizeSubjectIds(subjectIds).join("__");
}

export function buildSubjectCombinationLabel(
  subjectIds: readonly string[],
  subjectTitleMap: ReadonlyMap<string, string>
): string {
  return normalizeSubjectIds(subjectIds)
    .map((id) => subjectTitleMap.get(id) ?? id)
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
}

export async function getUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      role: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      profile: {
        select: {
          lastActiveAt: true,
        },
      },
    },
  });
  if (!user) throw Errors.notFound("Profile not found");

  if (user.role === "admin") {
    return {
      id: user.id,
      email: user.email,
      full_name: user.name,
      role: user.role,
      is_active: user.isActive,
      avatar_url: user.image,
      last_active_at: user.profile?.lastActiveAt?.toISOString() ?? null,
      department_id: null,
      department_code: null,
      department_name: null,
      registered_subject_ids: [],
      onboarding_completed: true,
      created_at: user.createdAt.toISOString(),
      updated_at: user.updatedAt.toISOString(),
    };
  }

  const access = await getAuthorizedStudentSubjectIds(userId);

  return {
    id: user.id,
    email: user.email,
    full_name: user.name,
    role: user.role,
    is_active: user.isActive,
    avatar_url: user.image,
    last_active_at: user.profile?.lastActiveAt?.toISOString() ?? null,
    department_id: access.departmentId,
    department_code: access.departmentCode,
    department_name: access.departmentName,
    registered_subject_ids: access.subjectIds,
    onboarding_completed: access.onboardingCompleted,
    created_at: user.createdAt.toISOString(),
    updated_at: user.updatedAt.toISOString(),
  };
}

export async function updateUserProfileName(userId: string, fullName: string) {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { name: fullName },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      createdAt: true,
    },
  });

  return {
    id: updated.id,
    email: updated.email,
    full_name: updated.name,
    role: updated.role,
    is_active: updated.isActive,
    created_at: updated.createdAt.toISOString(),
  };
}

export async function getStudentSubjectCombination(studentId: string) {
  const profile = await prisma.userProfile.findUnique({
    where: { userId: studentId },
  });

  const rawIds = profile?.registeredSubjectIds ?? [];
  const normalizedIds = normalizeSubjectIds(rawIds);

  if (normalizedIds.length === 0) {
    return {
      studentId,
      registeredSubjectIds: [],
      combinationKey: null,
      combinationLabel: null,
      subjects: [],
    };
  }

  const subjects = await prisma.subject.findMany({
    where: { id: { in: normalizedIds } },
    select: { id: true, title: true, subjectCode: true },
  });

  const titleMap = new Map(subjects.map((s) => [s.id, s.title]));
  const validIds = subjects.map((s) => s.id).sort();

  return {
    studentId,
    registeredSubjectIds: validIds,
    combinationKey: validIds.length > 0 ? buildSubjectCombinationKey(validIds) : null,
    combinationLabel: validIds.length > 0 ? buildSubjectCombinationLabel(validIds, titleMap) : null,
    subjects: subjects
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((s) => ({
        id: s.id,
        title: s.title,
        subjectCode: s.subjectCode,
      })),
  };
}

export async function updateStudentSubjectCombination(
  studentId: string,
  subjectIds: readonly string[],
  options?: { bypassDepartmentPolicy?: boolean }
) {
  const profile = await prisma.userProfile.findUnique({ where: { userId: studentId } });
  if (profile?.departmentId && !options?.bypassDepartmentPolicy) {
    const updated = await updateStudentSubjectsInCurrentDepartment({
      studentId,
      subjectIds,
    });
    return {
      studentId,
      registeredSubjectIds: updated.selectedSubjectIds,
      combinationKey: buildSubjectCombinationKey(updated.selectedSubjectIds),
      combinationLabel: updated.subjects.map((s) => s.title).join(", "),
      subjects: updated.subjects.map((s) => ({
        id: s.id,
        title: s.title,
        subjectCode: s.subjectCode,
      })),
    };
  }

  const normalizedIds = normalizeSubjectIds(subjectIds);
  const subjects = await prisma.subject.findMany({
    where: { id: { in: normalizedIds }, isPublished: true, isArchived: false },
    select: { id: true, title: true, subjectCode: true },
  });

  if (subjects.length !== normalizedIds.length) {
    throw Errors.validation("One or more selected subjects are invalid or unpublished.");
  }

  const titleMap = new Map(subjects.map((s) => [s.id, s.title]));
  const combinationKey = buildSubjectCombinationKey(normalizedIds);
  const combinationLabel = buildSubjectCombinationLabel(normalizedIds, titleMap);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.userProfile.upsert({
      where: { userId: studentId },
      update: {
        registeredSubjectIds: normalizedIds,
        subjectCombinationKey: combinationKey,
        subjectCombinationLabel: combinationLabel,
      },
      create: {
        userId: studentId,
        registeredSubjectIds: normalizedIds,
        subjectCombinationKey: combinationKey,
        subjectCombinationLabel: combinationLabel,
      },
    });

    await tx.studentSubject.updateMany({
      where: { studentId, subjectId: { notIn: normalizedIds }, status: "ACTIVE" },
      data: { status: "REMOVED" },
    });

    for (const sid of normalizedIds) {
      await tx.studentSubject.upsert({
        where: { studentId_subjectId: { studentId, subjectId: sid } },
        update: { status: "ACTIVE" },
        create: { studentId, subjectId: sid, status: "ACTIVE", selectedAt: now },
      });
    }
  });

  return {
    studentId,
    registeredSubjectIds: normalizedIds,
    combinationKey,
    combinationLabel,
    subjects: subjects.map((s) => ({
      id: s.id,
      title: s.title,
      subjectCode: s.subjectCode,
    })),
  };
}

export async function getAvailableSubjectsForStudentProfile(studentId: string) {
  const profile = await prisma.userProfile.findUnique({ where: { userId: studentId } });
  if (profile?.departmentId) {
    const listed = await listSubjectsForDepartment(profile.departmentId);
    return listed.subjects.map((s) => ({
      id: s.id,
      title: s.title,
      subjectCode: s.subjectCode,
      isCommon: s.isCommon,
    }));
  }
  return prisma.subject.findMany({
    where: { isPublished: true, isArchived: false },
    orderBy: { displayOrder: "asc" },
    select: { id: true, title: true, subjectCode: true },
  });
}

export async function recordHeartbeat(params: {
  studentId: string;
  subjectId?: string;
  topicId?: string;
  attemptId?: string;
  practiceAttemptId?: string;
  sessionId?: string;
}) {
  const { studentId, subjectId, topicId, attemptId, practiceAttemptId, sessionId } = params;

  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const nowMs = now.getTime();
    const today = now.toISOString().slice(0, 10);

    const [capSetting, securitySetting] = await Promise.all([
      tx.platformSetting.findUnique({ where: { key: "max_heartbeat_cap_seconds" } }),
      tx.platformSetting.findUnique({ where: { key: "assessment_security" } }),
    ]);

    const cap = Number(capSetting?.value ?? 45);
    const secVal = (securitySetting?.value ?? {}) as Record<string, unknown>;
    const heartbeatTimeoutMs = Number(secVal.heartbeatTimeoutSeconds ?? 120) * 1000;

    let delta = 0;

    if (attemptId) {
      const attempt = await tx.assessmentAttempt.findUnique({
        where: { id: attemptId },
      });

      if (attempt && attempt.studentId === studentId) {
        if (attempt.status !== "in_progress" || (attempt.lifecycleState && attempt.lifecycleState !== "ACTIVE")) {
          return {
            ok: true,
            terminated:
              attempt.lifecycleState === "TERMINATED" || attempt.lifecycleState === "ABANDONED",
            lifecycleState: attempt.lifecycleState ?? "SUBMITTED",
            reason: attempt.terminationReason ?? null,
          };
        }

        if (sessionId && attempt.activeSessionId && sessionId !== attempt.activeSessionId) {
          return {
            ok: true,
            terminated: true,
            lifecycleState: "TERMINATED",
            reason: "SESSION_CONFLICT",
          };
        }

        const lastMs = attempt.lastHeartbeatAt ? attempt.lastHeartbeatAt.getTime() : nowMs;
        const elapsedSinceLastMs = Math.max(0, nowMs - lastMs);

        if (elapsedSinceLastMs > heartbeatTimeoutMs) {
          await tx.assessmentAttempt.update({
            where: { id: attempt.id },
            data: {
              status: "abandoned",
              lifecycleState: "ABANDONED",
              terminationReason: "HEARTBEAT_EXPIRED",
              terminatedAt: now,
            },
          });

          await tx.studentTopicLock.updateMany({
            where: { studentId, topicId: attempt.topicId },
            data: { activeAttemptId: null },
          });

          return {
            ok: true,
            terminated: true,
            lifecycleState: "ABANDONED",
            reason: "HEARTBEAT_EXPIRED",
          };
        }

        delta = Math.min(cap, Math.max(0, Math.round(elapsedSinceLastMs / 1000)));
        await tx.assessmentAttempt.update({
          where: { id: attempt.id },
          data: {
            lastHeartbeatAt: now,
            activeDurationSeconds: { increment: delta },
          },
        });
      }
    } else if (practiceAttemptId) {
      const practice = await tx.practiceAttempt.findUnique({
        where: { id: practiceAttemptId },
      });
      if (practice && practice.studentId === studentId && practice.status === "in_progress") {
        delta = Math.min(cap, 15);
        await tx.practiceAttempt.update({
          where: { id: practice.id },
          data: {
            activeDurationSeconds: { increment: delta },
          },
        });
      }
    } else {
      delta = Math.min(cap, 15);
    }

    const sessionIdKey = `${studentId}__${today}__${subjectId ?? "none"}_${topicId ?? "none"}`;
    await tx.activitySession.upsert({
      where: { id: sessionIdKey },
      update: {
        activeDurationSeconds: { increment: delta },
        lastHeartbeatAt: now,
      },
      create: {
        id: sessionIdKey,
        studentId,
        activityDate: today,
        activeDurationSeconds: delta,
        lastHeartbeatAt: now,
        metadata: { subjectId: subjectId ?? null, topicId: topicId ?? null },
      },
    });

    await tx.userProfile.upsert({
      where: { userId: studentId },
      update: { lastActiveAt: now },
      create: { userId: studentId, lastActiveAt: now },
    });

    return {
      ok: true,
      terminated: false,
      deltaSeconds: delta,
    };
  });
}
