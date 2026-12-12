import React from "react";
import { requireActiveUser } from "@/modules/auth/server";
import { QuizBatchRunner } from "@/components/assessment/QuizBatchRunner";

export const dynamic = "force-dynamic";

export default async function TakeQuizBatchPage({
  params,
}: {
  params: Promise<{ batchId: string }>;
}) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;
  const { batchId } = await params;
  return <QuizBatchRunner batchId={batchId} />;
}
