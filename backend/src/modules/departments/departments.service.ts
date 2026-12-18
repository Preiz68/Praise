import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import {
  buildSubjectCombinationKey,
  buildSubjectCombinationLabel,
  normalizeSubjectIds,
} from "../users/users.service.js";

export interface AcademicSubjectPolicy {
  allowStudentSubjectChanges: boolean;
  minSubjects: number;
  maxSubjects: number;
}

export const DEFAULT_ACADEMIC_SUBJECT_POLICY: AcademicSubjectPolicy = {
  allowStudentSubjectChanges: true,
  minSubjects: 1,
  maxSubjects: 12,
};

const CORE_DEPARTMENTS = [
  {
    code: "SCIENCE",
    name: "Science",
    slug: "science",
    displayOrder: 1,
    description: "Natural sciences, mathematics, engineering, and health sciences track.",
  },
  {
    code: "ART",
    name: "Art",
    slug: "art",
    displayOrder: 2,
    description: "Humanities, languages, literature, law, and social arts track.",
  },
  {
    code: "COMMERCIAL",
    name: "Commercial",
    slug: "commercial",
    displayOrder: 3,
    description: "Commerce, accounting, economics, finance, and business administration track.",
  },
] as const;

let seededOnce = false;

function inferDepartmentsForExistingSubject(title: string): {
  codes: Array<"SCIENCE" | "ART" | "COMMERCIAL">;
  isCommon: boolean;
} {
  const lower = title.toLowerCase();
  if (
    lower.includes("english") ||
    lower.includes("civic") ||
    (lower.includes("math") && !lower.includes("further"))
  ) {
    return { codes: ["SCIENCE", "ART", "COMMERCIAL"], isCommon: true };
  }
  if (
    lower.includes("physic") ||
    lower.includes("chemist") ||
    lower.includes("biolog") ||
    lower.includes("further math") ||
    lower.includes("agric") ||
    lower.includes("computer") ||
    lower.includes("technical")
  ) {
    return { codes: ["SCIENCE"], isCommon: false };
  }
  if (
    lower.includes("literature") ||
    lower.includes("government") ||
    lower.includes("history") ||
    lower.includes("crs") ||
    lower.includes("irs") ||
    lower.includes("christian") ||
    lower.includes("islamic") ||
    lower.includes("french") ||
    lower.includes("fine art")
  ) {
    return { codes: ["ART"], isCommon: false };
  }
  if (
    lower.includes("commerce") ||
    lower.includes("account") ||
    lower.includes("economic") ||
    lower.includes("business") ||
    lower.includes("marketing") ||
    lower.includes("financial")
  ) {
    return {
      codes: lower.includes("economic") ? ["COMMERCIAL", "ART", "SCIENCE"] : ["COMMERCIAL"],
      isCommon: lower.includes("economic"),
    };
  }
  // Default unclassified legacy subjects to all departments so admins can refine without blocking students
  return { codes: ["SCIENCE", "ART", "COMMERCIAL"], isCommon: true };
}

export async function ensureDefaultDepartmentsSeeded(): Promise<void> {
  if (seededOnce) return;

  for (const dept of CORE_DEPARTMENTS) {
    await prisma.department.upsert({
      where: { code: dept.code },
      update: {},
      create: {
        code: dept.code,
        name: dept.name,
        slug: dept.slug,
        description: dept.description,
        displayOrder: dept.displayOrder,
        isActive: true,
      },
    });
  }

  const existingLinksCount = await prisma.departmentSubject.count();
  if (existingLinksCount === 0) {
    const [departments, subjects] = await Promise.all([
      prisma.department.findMany(),
      prisma.subject.findMany({ where: { isArchived: false } }),
    ]);
    const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d]));

    for (const subj of subjects) {
      const inferred = inferDepartmentsForExistingSubject(subj.title);
      for (const code of inferred.codes) {
        const d = deptByCode.get(code);
        if (!d) continue;
        await prisma.departmentSubject.upsert({
          where: { departmentId_subjectId: { departmentId: d.id, subjectId: subj.id } },
          update: {},
          create: {
            departmentId: d.id,
            subjectId: subj.id,
            isCommon: inferred.isCommon,
            isActive: true,
          },
        });
      }
    }
  }

  seededOnce = true;
}

export async function getAcademicSubjectPolicy(): Promise<AcademicSubjectPolicy> {
  const row = await prisma.platformSetting.findUnique({
    where: { key: "academic_subject_policy" },
  });
  const val = (row?.value ?? {}) as Partial<AcademicSubjectPolicy>;
  return {
    allowStudentSubjectChanges:
      typeof val.allowStudentSubjectChanges === "boolean"
        ? val.allowStudentSubjectChanges
        : DEFAULT_ACADEMIC_SUBJECT_POLICY.allowStudentSubjectChanges,
    minSubjects:
      typeof val.minSubjects === "number" && val.minSubjects >= 1
        ? val.minSubjects
        : DEFAULT_ACADEMIC_SUBJECT_POLICY.minSubjects,
    maxSubjects:
      typeof val.maxSubjects === "number" && val.maxSubjects >= 1
        ? val.maxSubjects
        : DEFAULT_ACADEMIC_SUBJECT_POLICY.maxSubjects,
  };
}

export async function listPublicDepartments() {
  await ensureDefaultDepartmentsSeeded();
  const [departments, allPublishedSubjects] = await Promise.all([
    prisma.department.findMany({
      where: { isActive: true },
      orderBy: { displayOrder: "asc" },
      include: {
        departmentSubjects: {
          where: {
            isActive: true,
            subject: { isPublished: true, isArchived: false },
          },
          include: {
            subject: {
              select: {
                id: true,
                title: true,
                slug: true,
                subjectCode: true,
                description: true,
                displayOrder: true,
              },
            },
          },
        },
      },
    }),
    prisma.subject.findMany({
      where: { isPublished: true, isArchived: false },
      orderBy: { displayOrder: "asc" },
      select: {
        id: true,
        title: true,
        slug: true,
        subjectCode: true,
        description: true,
        displayOrder: true,
      },
    }),
  ]);

  return {
    departments: departments.map((d) => {
      const sortedSubjects = d.departmentSubjects
        .map((ds) => ({
          id: ds.subject.id,
          title: ds.subject.title,
          slug: ds.subject.slug,
          subjectCode: ds.subject.subjectCode,
          description: ds.subject.description,
          displayOrder: ds.subject.displayOrder,
          isCommon: ds.isCommon,
        }))
        .sort((a, b) => a.displayOrder - b.displayOrder);

      return {
        id: d.id,
        code: d.code,
        name: d.name,
        slug: d.slug,
        description: d.description,
        displayOrder: d.displayOrder,
        subjectCount: sortedSubjects.length,
        subjects: sortedSubjects,
      };
    }),
    allPublishedSubjects,
  };
}

export async function resolveDepartmentByIdOrKey(idOrKey: string) {
  await ensureDefaultDepartmentsSeeded();
  const trimmed = idOrKey.trim();
  const dept = await prisma.department.findFirst({
    where: {
      OR: [
        { id: trimmed },
        { code: trimmed.toUpperCase() },
        { slug: trimmed.toLowerCase() },
      ],
    },
  });
  return dept;
}

export async function listSubjectsForDepartment(departmentIdOrKey: string) {
  const dept = await resolveDepartmentByIdOrKey(departmentIdOrKey);
  if (!dept || !dept.isActive) {
    throw Errors.notFound("Department not found or inactive", "DEPARTMENT_NOT_FOUND");
  }

  const links = await prisma.departmentSubject.findMany({
    where: {
      departmentId: dept.id,
      isActive: true,
      subject: { isPublished: true, isArchived: false },
    },
    include: {
      subject: {
        include: {
          _count: {
            select: {
              topics: { where: { isPublished: true, isArchived: false } },
              studyNotes: { where: { status: "PUBLISHED" } },
            },
          },
        },
      },
    },
    orderBy: { subject: { displayOrder: "asc" } },
  });

  return {
    department: {
      id: dept.id,
      code: dept.code,
      name: dept.name,
      slug: dept.slug,
      description: dept.description,
    },
    subjects: links.map((l) => ({
      id: l.subject.id,
      title: l.subject.title,
      slug: l.subject.slug,
      subjectCode: l.subject.subjectCode,
      description: l.subject.description,
      displayOrder: l.subject.displayOrder,
      isCommon: l.isCommon,
      topicsCount: l.subject._count.topics,
      notesCount: l.subject._count.studyNotes,
    })),
  };
}

export async function getAuthorizedStudentSubjectIds(studentId: string): Promise<{
  onboardingCompleted: boolean;
  departmentId: string | null;
  departmentCode: string | null;
  departmentName: string | null;
  subjectIds: string[];
}> {
  await ensureDefaultDepartmentsSeeded();
  const [profile, activeRows] = await Promise.all([
    prisma.userProfile.findUnique({
      where: { userId: studentId },
      include: { department: true },
    }),
    prisma.studentSubject.findMany({
      where: {
        studentId,
        status: "ACTIVE",
        subject: { isPublished: true, isArchived: false },
      },
      select: { subjectId: true },
    }),
  ]);

  let subjectIds = normalizeSubjectIds(activeRows.map((r) => r.subjectId));

  // Fallback for legacy registeredSubjectIds if student_subjects rows weren't backfilled yet
  if (subjectIds.length === 0 && (profile?.registeredSubjectIds?.length ?? 0) > 0) {
    const validLegacy = await prisma.subject.findMany({
      where: {
        id: { in: profile!.registeredSubjectIds },
        isPublished: true,
        isArchived: false,
      },
      select: { id: true },
    });
    subjectIds = normalizeSubjectIds(validLegacy.map((s) => s.id));
  }

  const department = profile?.department && profile.department.isActive ? profile.department : null;
  const onboardingCompleted = Boolean(
    department && subjectIds.length > 0 && profile?.onboardingCompletedAt
  );

  return {
    onboardingCompleted,
    departmentId: department?.id ?? null,
    departmentCode: department?.code ?? null,
    departmentName: department?.name ?? null,
    subjectIds,
  };
}

export async function assertStudentSubjectAccess(
  studentId: string,
  subjectId: string
): Promise<void> {
  const access = await getAuthorizedStudentSubjectIds(studentId);
  if (!access.onboardingCompleted || !access.departmentId) {
    throw Errors.forbidden(
      "Please complete your academic department and subject setup first.",
      "ONBOARDING_REQUIRED"
    );
  }
  if (!access.subjectIds.includes(subjectId)) {
    throw Errors.forbidden(
      "You do not have access to this subject. Only your selected department subjects are accessible.",
      "SUBJECT_ACCESS_DENIED"
    );
  }

  const subject = await prisma.subject.findUnique({
    where: { id: subjectId },
    select: { isPublished: true, isArchived: true },
  });
  if (!subject || !subject.isPublished || subject.isArchived) {
    throw Errors.notFound("Subject is not currently available.", "SUBJECT_UNAVAILABLE");
  }
}

export async function getStudentAcademicProfileDTO(studentId: string) {
  await ensureDefaultDepartmentsSeeded();
  const [profile, activeStudentSubjects, policy, pendingRequests] = await Promise.all([
    prisma.userProfile.findUnique({
      where: { userId: studentId },
      include: { department: true },
    }),
    prisma.studentSubject.findMany({
      where: {
        studentId,
        status: "ACTIVE",
        subject: { isPublished: true, isArchived: false },
      },
      include: {
        subject: {
          select: {
            id: true,
            title: true,
            slug: true,
            subjectCode: true,
            description: true,
            displayOrder: true,
          },
        },
      },
      orderBy: { subject: { displayOrder: "asc" } },
    }),
    getAcademicSubjectPolicy(),
    prisma.academicChangeRequest.findMany({
      where: { studentId },
      include: {
        requestedDepartment: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  let subjects = activeStudentSubjects.map((r) => r.subject);
  if (subjects.length === 0 && (profile?.registeredSubjectIds?.length ?? 0) > 0) {
    subjects = await prisma.subject.findMany({
      where: {
        id: { in: profile!.registeredSubjectIds },
        isPublished: true,
        isArchived: false,
      },
      select: {
        id: true,
        title: true,
        slug: true,
        subjectCode: true,
        description: true,
        displayOrder: true,
      },
      orderBy: { displayOrder: "asc" },
    });
  }

  const department = profile?.department && profile.department.isActive
    ? {
        id: profile.department.id,
        code: profile.department.code,
        name: profile.department.name,
        slug: profile.department.slug,
      }
    : null;

  const onboardingCompleted = Boolean(
    department && subjects.length > 0 && profile?.onboardingCompletedAt
  );

  let departmentSubjects: Awaited<ReturnType<typeof listSubjectsForDepartment>>["subjects"] = [];
  if (department) {
    const listed = await listSubjectsForDepartment(department.id);
    departmentSubjects = listed.subjects;
  }

  const selectedSubjectIds = subjects.map((s) => s.id);
  const combinationLabel = subjects.length > 0 ? subjects.map((s) => s.title).join(", ") : null;

  return {
    studentId,
    departmentId: department?.id ?? null,
    department,
    subjects,
    selectedSubjectIds,
    registeredSubjectIds: selectedSubjectIds,
    combinationLabel,
    availableDepartmentSubjects: departmentSubjects,
    isComplete: onboardingCompleted,
    onboardingCompleted,
    onboardingCompletedAt: profile?.onboardingCompletedAt?.toISOString() ?? null,
    policy,
    changeRequests: pendingRequests.map((r) => ({
      id: r.id,
      requestType: r.requestType,
      requestedDepartment: r.requestedDepartment,
      requestedSubjectIds: r.requestedSubjectIds,
      reason: r.reason,
      status: r.status,
      reviewNotes: r.reviewNotes,
      createdAt: r.createdAt.toISOString(),
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
    })),
  };
}

export async function validateDepartmentAndSubjects(
  departmentIdOrKey: string,
  rawSubjectIds: readonly string[],
  policy?: AcademicSubjectPolicy
) {
  const effectivePolicy = policy ?? (await getAcademicSubjectPolicy());
  const dept = await resolveDepartmentByIdOrKey(departmentIdOrKey);
  if (!dept || !dept.isActive) {
    throw Errors.validation("Selected department is invalid or inactive.");
  }

  const normalizedIds = normalizeSubjectIds(rawSubjectIds);
  if (normalizedIds.length < effectivePolicy.minSubjects) {
    throw Errors.validation(
      `Please select at least ${effectivePolicy.minSubjects} subject(s).`
    );
  }
  if (normalizedIds.length > effectivePolicy.maxSubjects) {
    throw Errors.validation(
      `You can select at most ${effectivePolicy.maxSubjects} subjects.`
    );
  }

  const validLinks = await prisma.departmentSubject.findMany({
    where: {
      departmentId: dept.id,
      subjectId: { in: normalizedIds },
      isActive: true,
      subject: { isPublished: true, isArchived: false },
    },
    include: {
      subject: { select: { id: true, title: true, subjectCode: true } },
    },
  });

  if (validLinks.length !== normalizedIds.length) {
    throw Errors.validation(
      "One or more selected subjects do not belong to the chosen department or are unavailable."
    );
  }

  return {
    department: dept,
    normalizedIds,
    subjects: validLinks.map((l) => l.subject),
  };
}

export async function saveStudentAcademicSetup(params: {
  studentId: string;
  departmentId: string;
  subjectIds: readonly string[];
  allowDepartmentOverwrite?: boolean;
}) {
  const { studentId, departmentId, subjectIds, allowDepartmentOverwrite = false } = params;
  await ensureDefaultDepartmentsSeeded();

  const existingProfile = await prisma.userProfile.findUnique({
    where: { userId: studentId },
  });

  const { department, normalizedIds, subjects } = await validateDepartmentAndSubjects(
    departmentId,
    subjectIds
  );

  if (
    existingProfile?.onboardingCompletedAt &&
    existingProfile.departmentId &&
    existingProfile.departmentId !== department.id &&
    !allowDepartmentOverwrite
  ) {
    throw Errors.forbidden(
      "Department changes after onboarding require administrator approval.",
      "DEPARTMENT_CHANGE_REQUIRES_APPROVAL"
    );
  }

  const titleMap = new Map(subjects.map((s) => [s.id, s.title]));
  const combinationKey = buildSubjectCombinationKey(normalizedIds);
  const combinationLabel = buildSubjectCombinationLabel(normalizedIds, titleMap);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.userProfile.upsert({
      where: { userId: studentId },
      update: {
        departmentId: department.id,
        onboardingCompletedAt: existingProfile?.onboardingCompletedAt ?? now,
        registeredSubjectIds: normalizedIds,
        subjectCombinationKey: combinationKey,
        subjectCombinationLabel: combinationLabel,
      },
      create: {
        userId: studentId,
        departmentId: department.id,
        onboardingCompletedAt: now,
        registeredSubjectIds: normalizedIds,
        subjectCombinationKey: combinationKey,
        subjectCombinationLabel: combinationLabel,
        lastActiveAt: now,
      },
    });

    // Mark removed subjects as REMOVED (preserving historical records)
    await tx.studentSubject.updateMany({
      where: {
        studentId,
        subjectId: { notIn: normalizedIds },
        status: "ACTIVE",
      },
      data: { status: "REMOVED" },
    });

    for (const sid of normalizedIds) {
      await tx.studentSubject.upsert({
        where: { studentId_subjectId: { studentId, subjectId: sid } },
        update: { status: "ACTIVE" },
        create: {
          studentId,
          subjectId: sid,
          status: "ACTIVE",
          selectedAt: now,
        },
      });
    }
  });

  return getStudentAcademicProfileDTO(studentId);
}

export async function updateStudentSubjectsInCurrentDepartment(params: {
  studentId: string;
  subjectIds: readonly string[];
}) {
  const { studentId, subjectIds } = params;
  await ensureDefaultDepartmentsSeeded();

  const [profile, policy] = await Promise.all([
    prisma.userProfile.findUnique({ where: { userId: studentId } }),
    getAcademicSubjectPolicy(),
  ]);

  if (!profile?.departmentId) {
    throw Errors.forbidden(
      "Please select your academic department first.",
      "ONBOARDING_REQUIRED"
    );
  }

  if (profile.onboardingCompletedAt && !policy.allowStudentSubjectChanges) {
    throw Errors.forbidden(
      "Direct subject changes are disabled by administrator policy. Submit a change request instead.",
      "SUBJECT_CHANGE_RESTRICTED"
    );
  }

  return saveStudentAcademicSetup({
    studentId,
    departmentId: profile.departmentId,
    subjectIds,
    allowDepartmentOverwrite: false,
  });
}
