import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import { getCompetitiveProfile } from "@/modules/arena/profile-service";

export const GET = createProtectedRoute<undefined, { studentId: string }>(
  {
    auth: "user",
    routeName: "GET /api/arena/profile/[studentId]",
  },
  async ({ auth, params }) => {
    const targetId = params.studentId === "me" ? auth.userId : params.studentId;
    if (!docIdSchema.safeParse(targetId).success) {
      throw Errors.validation("Invalid student profile ID");
    }
    const profile = await getCompetitiveProfile(targetId);
    return { profile };
  }
);
