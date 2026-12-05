import React from "react";
import { requireActiveUser } from "@/modules/auth/server";
import { AssessmentRunner } from "@/components/assessment/AssessmentRunner";

export default async function TopicAssessPage({
  params,
}: {
  params: Promise<{ topicId: string }>;
}) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const { topicId } = await params;
  return <AssessmentRunner topicId={topicId} />;
}
