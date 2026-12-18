import { Router } from "express";
import { z } from "zod";
import { requireActiveUser, requireAdmin } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { rateLimitMiddleware } from "../../middleware/rate-limit.js";
import { prisma } from "../../database/prisma.js";
import { Errors } from "../../utils/errors.js";
import { logAdminAudit, slugify } from "../curriculum/curriculum.service.js";
import {
  ensureDefaultDepartmentsSeeded,
  getAcademicSubjectPolicy,
  getStudentAcademicProfileDTO,
  listPublicDepartments,
  listSubjectsForDepartment,
  saveStudentAcademicSetup,
  updateStudentSubjectsInCurrentDepartment,
  validateDepartmentAndSubjects,
} from "./departments.service.js";

// ============================================================================
// PUBLIC DEPARTMENTS ROUTER (/api/departments)
// ============================================================================

export const publicDepartmentsRouter = Router();

publicDepartmentsRouter.get("/", async (_req, res) => {
  const payload = await listPublicDepartments();
  res.json(payload);
});

publicDepartmentsRouter.get("/:id/subjects", async (req, res) => {
  const id = String(req.params.id ?? "");
  const data = await listSubjectsForDepartment(id);
  res.json(data);
});

// ============================================================================
// STUDENT ACADEMIC PROFILE ROUTER (/api/students/me)
// ============================================================================

export const studentAcademicRouter = Router();
studentAcademicRouter.use(requireActiveUser);

const academicSetupSchema = z.object({
  departmentId: z.string().min(1, "Department is required"),
  subjectIds: z.array(z.string().min(1)).min(1, "Select at least one subject").max(20),
});

const studentSubjectsUpdateSchema = z.object({
  subjectIds: z.array(z.string().min(1)).min(1, "Select at least one subject").max(20),
});

const changeRequestSchema = z.object({
  requestType: z.enum(["DEPARTMENT_CHANGE", "SUBJECT_CHANGE"]),
  requestedDepartmentId: z.string().min(1).optional(),
  requestedSubjectIds: z.array(z.string().min(1)).min(1).max(20),
  reason: z.string().trim().min(3, "Please provide a brief reason").max(600),
});

studentAcademicRouter.get("/academic-profile", async (req, res) => {
  const profile = await getStudentAcademicProfileDTO(req.authUser!.id);
  res.json({ academicProfile: profile });
});

studentAcademicRouter.put(
  "/academic-profile",
  rateLimitMiddleware({ keyPrefix: "academic-profile", maxRequests: 15, windowMs: 60_000 }),
  validateBody(academicSetupSchema),
  async (req, res) => {
    const profile = await saveStudentAcademicSetup({
      studentId: req.authUser!.id,
      departmentId: req.body.departmentId,
      subjectIds: req.body.subjectIds,
      allowDepartmentOverwrite: false,
    });
    res.json({ academicProfile: profile });
  }
);

studentAcademicRouter.get("/subjects", async (req, res) => {
  const profile = await getStudentAcademicProfileDTO(req.authUser!.id);
  res.json({
    department: profile.department,
    subjects: profile.subjects,
    selectedSubjectIds: profile.selectedSubjectIds,
    availableDepartmentSubjects: profile.availableDepartmentSubjects,
    policy: profile.policy,
  });
});

studentAcademicRouter.put(
  "/subjects",
  rateLimitMiddleware({ keyPrefix: "student-subjects", maxRequests: 15, windowMs: 60_000 }),
  validateBody(studentSubjectsUpdateSchema),
  async (req, res) => {
    const profile = await updateStudentSubjectsInCurrentDepartment({
      studentId: req.authUser!.id,
      subjectIds: req.body.subjectIds,
    });
    res.json({ academicProfile: profile });
  }
);

studentAcademicRouter.post(
  "/change-requests",
  rateLimitMiddleware({ keyPrefix: "academic-change-req", maxRequests: 10, windowMs: 60_000 }),
  validateBody(changeRequestSchema),
  async (req, res) => {
    const studentId = req.authUser!.id;
    const { requestType, requestedDepartmentId, requestedSubjectIds, reason } = req.body;

    const currentProfile = await prisma.userProfile.findUnique({ where: { userId: studentId } });
    const targetDeptId =
      requestType === "DEPARTMENT_CHANGE"
        ? requestedDepartmentId
        : (requestedDepartmentId ?? currentProfile?.departmentId ?? undefined);

    if (!targetDeptId) {
      throw Errors.validation("Target department is required for this change request.");
    }

    const validated = await validateDepartmentAndSubjects(targetDeptId, requestedSubjectIds);

    const existingPending = await prisma.academicChangeRequest.findFirst({
      where: { studentId, status: "PENDING" },
    });
    if (existingPending) {
      throw Errors.conflict(
        "You already have a pending academic change request awaiting administrator review."
      );
    }

    const created = await prisma.academicChangeRequest.create({
      data: {
        studentId,
        requestType,
        requestedDepartmentId: validated.department.id,
        requestedSubjectIds: validated.normalizedIds,
        reason,
        status: "PENDING",
      },
    });

    res.status(201).json({ request: created });
  }
);

// ============================================================================
// ADMIN DEPARTMENTS & SUBJECT MAPPING ROUTER (/api/admin/departments)
// ============================================================================

export const adminDepartmentsRouter = Router();
adminDepartmentsRouter.use(requireAdmin);

const departmentInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .transform((s) => s.toUpperCase().replace(/[^A-Z0-9_]/g, "_")),
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().optional(),
  description: z.string().trim().max(400).default(""),
  displayOrder: z.number().int().min(1).max(100).default(1),
  isActive: z.boolean().default(true),
});

const departmentSubjectsAssignSchema = z.object({
  subjectIds: z.array(z.string().min(1)),
  commonSubjectIds: z.array(z.string().min(1)).optional(),
});

const subjectDepartmentsAssignSchema = z.object({
  departmentIds: z.array(z.string().min(1)),
  isCommon: z.boolean().optional(),
});

const policyUpdateSchema = z.object({
  allowStudentSubjectChanges: z.boolean(),
  minSubjects: z.number().int().min(1).max(12),
  maxSubjects: z.number().int().min(1).max(20),
});

adminDepartmentsRouter.get("/", async (_req, res) => {
  await ensureDefaultDepartmentsSeeded();

  const [departments, subjects, activeStudentSubjects, policy, pendingRequestsCount] =
    await Promise.all([
      prisma.department.findMany({
        orderBy: { displayOrder: "asc" },
        include: {
          departmentSubjects: {
            where: { isActive: true },
            include: {
              subject: {
                select: {
                  id: true,
                  title: true,
                  subjectCode: true,
                  isPublished: true,
                  isArchived: true,
                },
              },
            },
          },
          _count: {
            select: { studentProfiles: true },
          },
        },
      }),
      prisma.subject.findMany({
        orderBy: { displayOrder: "asc" },
        include: {
          departmentSubjects: {
            where: { isActive: true },
            select: { departmentId: true, isCommon: true },
          },
          _count: {
            select: {
              topics: { where: { isArchived: false } },
              studyNotes: true,
            },
          },
        },
      }),
      prisma.studentSubject.groupBy({
        by: ["subjectId"],
        where: { status: "ACTIVE" },
        _count: { studentId: true },
      }),
      getAcademicSubjectPolicy(),
      prisma.academicChangeRequest.count({ where: { status: "PENDING" } }),
    ]);

  const studentCountBySubject = new Map(
    activeStudentSubjects.map((g) => [g.subjectId, g._count.studentId])
  );

  res.json({
    departments: departments.map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      slug: d.slug,
      description: d.description,
      displayOrder: d.displayOrder,
      isActive: d.isActive,
      studentsCount: d._count.studentProfiles,
      subjects: d.departmentSubjects
        .filter((ds) => !ds.subject.isArchived)
        .map((ds) => ({
          id: ds.subject.id,
          title: ds.subject.title,
          subjectCode: ds.subject.subjectCode,
          isPublished: ds.subject.isPublished,
          isCommon: ds.isCommon,
          selectedStudentsCount: studentCountBySubject.get(ds.subject.id) ?? 0,
        })),
    })),
    subjects: subjects.map((s) => ({
      id: s.id,
      title: s.title,
      slug: s.slug,
      subjectCode: s.subjectCode,
      description: s.description,
      displayOrder: s.displayOrder,
      isPublished: s.isPublished,
      isArchived: s.isArchived,
      topicsCount: s._count.topics,
      notesCount: s._count.studyNotes,
      selectedStudentsCount: studentCountBySubject.get(s.id) ?? 0,
      departmentIds: s.departmentSubjects.map((ds) => ds.departmentId),
      isCommon:
        departments.filter((d) => d.isActive).length > 0 &&
        departments
          .filter((d) => d.isActive)
          .every((d) => s.departmentSubjects.some((ds) => ds.departmentId === d.id)),
    })),
    policy,
    pendingRequestsCount,
  });
});

adminDepartmentsRouter.post(
  "/",
  validateBody(departmentInputSchema),
  async (req, res) => {
    const slug = req.body.slug ? slugify(req.body.slug) : slugify(req.body.name);
    const dept = await prisma.department.create({
      data: {
        code: req.body.code,
        name: req.body.name,
        slug,
        description: req.body.description,
        displayOrder: req.body.displayOrder,
        isActive: req.body.isActive,
      },
    });
    await logAdminAudit({
      adminId: req.authUser!.id,
      action: "CREATE_DEPARTMENT",
      targetType: "department",
      targetId: dept.id,
    });
    res.status(201).json({ department: dept });
  }
);

adminDepartmentsRouter.put(
  "/:id",
  validateBody(departmentInputSchema.partial()),
  async (req, res) => {
    const id = String(req.params.id ?? "");
    const dept = await prisma.department.update({
      where: { id },
      data: {
        ...(req.body.code !== undefined ? { code: req.body.code } : {}),
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.slug !== undefined ? { slug: slugify(req.body.slug) } : {}),
        ...(req.body.description !== undefined ? { description: req.body.description } : {}),
        ...(req.body.displayOrder !== undefined ? { displayOrder: req.body.displayOrder } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
      },
    });
    await logAdminAudit({
      adminId: req.authUser!.id,
      action: "UPDATE_DEPARTMENT",
      targetType: "department",
      targetId: id,
    });
    res.json({ department: dept });
  }
);

adminDepartmentsRouter.post(
  "/:id/subjects",
  validateBody(departmentSubjectsAssignSchema),
  async (req, res) => {
    const departmentId = String(req.params.id ?? "");
    const subjectIds = Array.from(new Set<string>(req.body.subjectIds));
    const commonSet = new Set<string>(req.body.commonSubjectIds ?? []);

    const dept = await prisma.department.findUnique({ where: { id: departmentId } });
    if (!dept) throw Errors.notFound("Department not found");

    await prisma.$transaction(async (tx) => {
      await tx.departmentSubject.updateMany({
        where: {
          departmentId,
          subjectId: { notIn: subjectIds },
        },
        data: { isActive: false },
      });

      for (const subjectId of subjectIds) {
        await tx.departmentSubject.upsert({
          where: { departmentId_subjectId: { departmentId, subjectId } },
          update: {
            isActive: true,
            ...(req.body.commonSubjectIds ? { isCommon: commonSet.has(subjectId) } : {}),
          },
          create: {
            departmentId,
            subjectId,
            isActive: true,
            isCommon: commonSet.has(subjectId),
          },
        });
      }
    });

    await logAdminAudit({
      adminId: req.authUser!.id,
      action: "ASSIGN_DEPARTMENT_SUBJECTS",
      targetType: "department",
      targetId: departmentId,
      details: { count: subjectIds.length },
    });

    res.json({ ok: true, assignedCount: subjectIds.length });
  }
);

adminDepartmentsRouter.post(
  "/subjects/:subjectId/assignments",
  validateBody(subjectDepartmentsAssignSchema),
  async (req, res) => {
    const subjectId = String(req.params.subjectId ?? "");
    const departmentIds = Array.from(new Set<string>(req.body.departmentIds));
    const isCommon = Boolean(req.body.isCommon);

    const subject = await prisma.subject.findUnique({ where: { id: subjectId } });
    if (!subject) throw Errors.notFound("Subject not found");

    await prisma.$transaction(async (tx) => {
      await tx.departmentSubject.updateMany({
        where: {
          subjectId,
          departmentId: { notIn: departmentIds },
        },
        data: { isActive: false, isCommon: false },
      });

      for (const departmentId of departmentIds) {
        await tx.departmentSubject.upsert({
          where: { departmentId_subjectId: { departmentId, subjectId } },
          update: { isActive: true, isCommon },
          create: { departmentId, subjectId, isActive: true, isCommon },
        });
      }
    });

    await logAdminAudit({
      adminId: req.authUser!.id,
      action: "UPDATE_SUBJECT_DEPARTMENTS",
      targetType: "subject",
      targetId: subjectId,
      details: { departmentIds, isCommon },
    });

    res.json({ ok: true });
  }
);

adminDepartmentsRouter.put(
  "/policy/settings",
  validateBody(policyUpdateSchema),
  async (req, res) => {
    if (req.body.minSubjects > req.body.maxSubjects) {
      throw Errors.validation("Minimum subjects cannot exceed maximum subjects.");
    }
    await prisma.platformSetting.upsert({
      where: { key: "academic_subject_policy" },
      update: { value: req.body, updatedBy: req.authUser!.id },
      create: { key: "academic_subject_policy", value: req.body, updatedBy: req.authUser!.id },
    });
    res.json({ ok: true, policy: req.body });
  }
);

adminDepartmentsRouter.get("/change-requests", async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const requests = await prisma.academicChangeRequest.findMany({
    where: status
      ? { status: status as "PENDING" | "APPROVED" | "REJECTED" }
      : undefined,
    include: {
      student: {
        select: {
          id: true,
          name: true,
          email: true,
          profile: { include: { department: { select: { id: true, name: true, code: true } } } },
        },
      },
      requestedDepartment: { select: { id: true, name: true, code: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const allSubjIds = Array.from(
    new Set(requests.flatMap((r) => r.requestedSubjectIds))
  );
  const subjects = allSubjIds.length
    ? await prisma.subject.findMany({
        where: { id: { in: allSubjIds } },
        select: { id: true, title: true, subjectCode: true },
      })
    : [];
  const subjMap = new Map(subjects.map((s) => [s.id, s]));

  res.json({
    requests: requests.map((r) => ({
      id: r.id,
      requestType: r.requestType,
      status: r.status,
      reason: r.reason,
      reviewNotes: r.reviewNotes,
      createdAt: r.createdAt.toISOString(),
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      student: {
        id: r.student.id,
        name: r.student.name,
        email: r.student.email,
        currentDepartment: r.student.profile?.department ?? null,
      },
      requestedDepartment: r.requestedDepartment,
      requestedSubjects: r.requestedSubjectIds
        .map((id) => subjMap.get(id))
        .filter(Boolean),
    })),
  });
});

adminDepartmentsRouter.post(
  "/change-requests/:requestId/resolve",
  validateBody(
    z.object({
      decision: z.enum(["APPROVED", "REJECTED"]),
      reviewNotes: z.string().trim().max(500).optional(),
    })
  ),
  async (req, res) => {
    const requestId = String(req.params.requestId ?? "");
    const { decision, reviewNotes } = req.body;

    const changeReq = await prisma.academicChangeRequest.findUnique({
      where: { id: requestId },
    });
    if (!changeReq) throw Errors.notFound("Change request not found");
    if (changeReq.status !== "PENDING") {
      throw Errors.conflict("This change request has already been resolved.");
    }

    if (decision === "APPROVED") {
      const profile = await prisma.userProfile.findUnique({
        where: { userId: changeReq.studentId },
      });
      const targetDepartmentId = changeReq.requestedDepartmentId ?? profile?.departmentId;
      if (!targetDepartmentId) {
        throw Errors.validation("Cannot approve request without a valid target department.");
      }

      await saveStudentAcademicSetup({
        studentId: changeReq.studentId,
        departmentId: targetDepartmentId,
        subjectIds: changeReq.requestedSubjectIds,
        allowDepartmentOverwrite: true,
      });
    }

    const updated = await prisma.academicChangeRequest.update({
      where: { id: requestId },
      data: {
        status: decision,
        reviewedBy: req.authUser!.id,
        reviewedAt: new Date(),
        reviewNotes: reviewNotes || null,
      },
    });

    await prisma.studentNotification.create({
      data: {
        studentId: changeReq.studentId,
        type: decision === "APPROVED" ? "ACADEMIC_REQUEST_APPROVED" : "ACADEMIC_REQUEST_REJECTED",
        title:
          decision === "APPROVED"
            ? "Academic Change Request Approved"
            : "Academic Change Request Declined",
        message:
          decision === "APPROVED"
            ? "Your department and subject selection update has been approved by an administrator."
            : `Your academic change request was declined.${reviewNotes ? ` Note: ${reviewNotes}` : ""}`,
      },
    });

    await logAdminAudit({
      adminId: req.authUser!.id,
      action: `RESOLVE_ACADEMIC_CHANGE_${decision}`,
      targetType: "academic_change_request",
      targetId: requestId,
    });

    res.json({ request: updated });
  }
);
