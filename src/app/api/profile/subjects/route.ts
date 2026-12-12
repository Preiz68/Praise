import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  getStudentSubjectCombination,
  updateStudentSubjectCombination,
} from "@/modules/users/subjects";

const updateSubjectsSchema = z.object({
  subjectIds: z.array(z.string().trim().min(1).max(128)).min(1).max(20),
});

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/profile/subjects",
  },
  async ({ auth }) => {
    const db = getAdminDb();
    const [combination, subjectsSnap] = await Promise.all([
      getStudentSubjectCombination(auth.userId),
      db.collection("subjects").where("is_published", "==", true).get(),
    ]);

    const availableSubjects = subjectsSnap.docs
      .filter((d) => d.data().is_archived !== true)
      .map((d) => ({
        id: d.id,
        title: String(d.data().title ?? "Subject"),
        subjectCode: typeof d.data().subject_code === "string" ? d.data().subject_code : null,
        displayOrder: Number(d.data().display_order ?? 1),
      }))
      .sort((a, b) => a.displayOrder - b.displayOrder);

    return {
      combination,
      availableSubjects,
    };
  }
);

export const PATCH = createProtectedRoute(
  {
    auth: "user",
    routeName: "PATCH /api/profile/subjects",
    rateLimit: { keyPrefix: "profile-subjects", maxRequests: 15, windowMs: 60_000 },
    bodySchema: updateSubjectsSchema,
  },
  async ({ auth, body }) => {
    const combination = await updateStudentSubjectCombination({
      studentId: auth.userId,
      subjectIds: body.subjectIds,
      updatedBy: auth.userId,
    });
    return { combination };
  }
);
