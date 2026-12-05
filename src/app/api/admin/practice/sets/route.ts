import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds, mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { uuidSchema } from "@/lib/validation/schemas";

const practiceSetSchema = z.object({
  subjectId: uuidSchema,
  topicId: uuidSchema.optional().nullable(),
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1000).default(""),
  isPublished: z.boolean().default(true),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const db = getAdminDb();
  const snap = await db.collection("practice_question_sets").get();
  const sets = mapSnapDocs(snap.docs).sort((a, b) =>
    String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))
  );

  const [subjectMap, topicMap] = await Promise.all([
    fetchDocsByIds<{ title: string }>(
      db.collection("subjects"),
      sets.map((s) => String(s.subject_id))
    ),
    fetchDocsByIds<{ title: string }>(
      db.collection("topics"),
      sets.filter((s) => Boolean(s.topic_id)).map((s) => String(s.topic_id))
    ),
  ]);

  const practiceSets = sets.map((s) => ({
    ...s,
    subjects: subjectMap.get(String(s.subject_id)) ?? null,
    topics: s.topic_id ? (topicMap.get(String(s.topic_id)) ?? null) : null,
  }));

  return NextResponse.json({ practiceSets });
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

  const parsed = practiceSetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  const db = getAdminDb();
  const now = new Date().toISOString();
  const ref = db.collection("practice_question_sets").doc();
  const docData = {
    subject_id: parsed.data.subjectId,
    topic_id: parsed.data.topicId ?? null,
    title: parsed.data.title,
    description: parsed.data.description,
    is_published: parsed.data.isPublished,
    created_at: now,
    updated_at: now,
  };
  await ref.set(docData);

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "practice_set.create",
    targetType: "practice_question_set",
    targetId: ref.id,
  });

  return NextResponse.json({ practiceSet: { id: ref.id, ...docData } }, { status: 201 });
}
