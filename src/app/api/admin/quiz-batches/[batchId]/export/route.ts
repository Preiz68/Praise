import { NextResponse } from "next/server";
import { createProtectedRoute } from "@/lib/http/handler";
import { exportQuizBatchResultsCsv } from "@/modules/quiz-batches/grading-service";

export const GET = createProtectedRoute<undefined, { batchId: string }>(
  {
    auth: "admin",
    routeName: "GET /api/admin/quiz-batches/[batchId]/export",
  },
  async ({ params }) => {
    const csv = await exportQuizBatchResultsCsv(params.batchId);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="quiz-batch-${params.batchId}-results.csv"`,
      },
    });
  }
);
