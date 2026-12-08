import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { subjectInputSchema } from "@/lib/validation/schemas";
import { slugify } from "@/lib/utils/format";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const includeStats = request.nextUrl.searchParams.get("includeStats") === "1";
  const db = getAdminDb();
  const snap = await db.collection("subjects").orderBy("display_order", "asc").get();

  if (!includeStats) {
    const subjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return NextResponse.json({ subjects });
  }

  const [topicsSnap, setsSnap, questionsSnap, progressSnap] = await Promise.all([
    db.collection("topics").get(),
    db.collection("question_sets").get(),
    db.collection("questions").get(),
    db.collection("student_subject_progress").get(),
  ]);

  const topicCountBySubject = new Map<string, number>();
  const topicToSubject = new Map<string, string>();
  for (const d of topicsSnap.docs) {
    const data = d.data();
    const sId = String(data.subject_id ?? "");
    topicToSubject.set(d.id, sId);
    if (data.is_archived !== true) {
      topicCountBySubject.set(sId, (topicCountBySubject.get(sId) ?? 0) + 1);
    }
  }

  const setToSubject = new Map<string, string>();
  for (const d of setsSnap.docs) {
    const sId = topicToSubject.get(String(d.data().topic_id ?? ""));
    if (sId) setToSubject.set(d.id, sId);
  }

  const questionCountBySubject = new Map<string, number>();
  for (const d of questionsSnap.docs) {
    const data = d.data();
    if (data.status === "archived") continue;
    const sId =
      (data.subject_id as string | undefined) ||
      setToSubject.get(String(data.question_set_id ?? ""));
    if (sId) {
      questionCountBySubject.set(sId, (questionCountBySubject.get(sId) ?? 0) + 1);
    }
  }

  const enrolledBySubject = new Map<string, Set<string>>();
  for (const d of progressSnap.docs) {
    const data = d.data();
    const sId = String(data.subject_id ?? "");
    const stId = String(data.student_id ?? "");
    if (sId && stId) {
      const set = enrolledBySubject.get(sId) ?? new Set<string>();
      set.add(stId);
      enrolledBySubject.set(sId, set);
    }
  }

  const subjects = snap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
    topic_count: topicCountBySubject.get(d.id) ?? 0,
    question_count: questionCountBySubject.get(d.id) ?? 0,
    enrolled_count: enrolledBySubject.get(d.id)?.size ?? 0,
  }));

  return NextResponse.json({ subjects });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = subjectInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  const db = getAdminDb();
  const slug = slugify(parsed.data.slug ?? parsed.data.title);
  const existingSlug = await db.collection("subjects").where("slug", "==", slug).limit(1).get();
  const finalSlug = existingSlug.empty ? slug : `${slug}-${Date.now()}`;

  const now = new Date().toISOString();
  const ref = db.collection("subjects").doc();
  const docData = {
    title: parsed.data.title,
    slug: finalSlug,
    subject_code: parsed.data.subjectCode ?? "",
    icon: parsed.data.icon ?? null,
    description: parsed.data.description,
    display_order: parsed.data.displayOrder,
    is_published: parsed.data.isArchived ? false : parsed.data.isPublished,
    is_archived: parsed.data.isArchived ?? false,
    created_by: auth.ctx.userId,
    created_at: now,
    updated_at: now,
  };
  await ref.set(docData);

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "subject.create",
    targetType: "subject",
    targetId: ref.id,
    details: { title: docData.title, subjectCode: docData.subject_code },
  });

  return NextResponse.json({ subject: { id: ref.id, ...docData } }, { status: 201 });
}
