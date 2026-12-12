import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { updateStudentSubjectCombination } from "@/modules/users/subjects";

const adminUpdateSubjectsSchema = z.object({
  subjectIds: z.array(z.string().trim().min(1).max(128)).min(1).max(20),
});

export const PATCH = createProtectedRoute<typeof adminUpdateSubjectsSchema, { studentId: string }>(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/students/[studentId]/subjects",
    rateLimit: { keyPrefix: "admin-student-subjects", maxRequests: 30, windowMs: 60_000 },
    bodySchema: adminUpdateSubjectsSchema,
  },
  async ({ auth, body, params }) => {
    const combination = await updateStudentSubjectCombination({
      studentId: params.studentId,
      subjectIds: body.subjectIds,
      updatedBy: auth.userId,
    });
    return { combination };
  }
);
