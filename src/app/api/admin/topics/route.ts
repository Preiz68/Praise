import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { topicInputSchema, uuidSchema } from "@/lib/validation/schemas";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const subjectId = request.nextUrl.searchParams.get("subjectId");
  const db = getAdminDb();

  let snap;
  if (subjectId && uuidSchema.safeParse(subjectId).success) {
    snap = await db
      .collection("topics")
      .where("subject_id", "==", subjectId)
      .orderBy("display_order", "asc")
      .get();
  } else {
    snap = await db.collection("topics").orderBy("display_order", "asc").get();
  }

  const topics = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return NextResponse.json({ topics });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = topicInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  const db = getAdminDb();
  const now = new Date().toISOString();
  const ref = db.collection("topics").doc();
  const docData = {
    subject_id: parsed.data.subjectId,
    title: parsed.data.title,
    description: parsed.data.description,
    display_order: parsed.data.displayOrder,
    is_published: parsed.data.isArchived ? false : parsed.data.isPublished,
    is_archived: parsed.data.isArchived ?? false,
    mastery_threshold: parsed.data.masteryThreshold,
    assessment_config: {
      shuffle_questions: parsed.data.shuffleQuestions,
      allow_retakes: true,
    },
    created_at: now,
    updated_at: now,
  };
  await ref.set(docData);

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "topic.create",
    targetType: "topic",
    targetId: ref.id,
    details: { title: docData.title, subjectId: docData.subject_id },
  });

  return NextResponse.json({ topic: { id: ref.id, ...docData } }, { status: 201 });
}
