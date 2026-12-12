import { createProtectedRoute } from "@/lib/http/handler";
import { listStudentQuizBatches } from "@/modules/quiz-batches/student-service";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/student/quiz-batches",
  },
  async ({ auth }) => {
    const batches = await listStudentQuizBatches(auth.userId);
    return { batches };
  }
);
