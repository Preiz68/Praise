import { NextResponse } from "next/server";
import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { createProtectedRoute } from "@/lib/http/handler";
import { docIdSchema, questionInputSchema } from "@/lib/validation/schemas";
import { createStructuredQuestion } from "@/modules/question-bank/service";
import { bumpQuestionSetVersion } from "@/modules/sync/service";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/questions",
  },
  async ({ request }) => {
    const sp = request.nextUrl.searchParams;
    const questionSetId = sp.get("questionSetId");
    const subjectId = sp.get("subjectId");
    const topicId = sp.get("topicId");
    const questionType = sp.get("questionType");
    const status = sp.get("status");
    const difficulty = sp.get("difficulty");
    const search = (sp.get("search") ?? "").trim().toLowerCase();
    const limitParam = Number(sp.get("limit") ?? 100);
    const offsetParam = Number(sp.get("offset") ?? 0);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 500) : 100;
    const offset = Number.isFinite(offsetParam) ? Math.max(0, offsetParam) : 0;

    const db = getAdminDb();

    const [questionsSnap, setsSnap, topicsSnap, subjectsSnap] = await Promise.all([
      questionSetId && docIdSchema.safeParse(questionSetId).success
        ? db.collection("questions").where("question_set_id", "==", questionSetId).get()
        : db.collection("questions").get(),
      db.collection("question_sets").get(),
      db.collection("topics").get(),
      db.collection("subjects").get(),
    ]);

    const setMap = new Map<
      string,
      { title: string; topic_id: string; is_published: boolean; is_active: boolean }
    >();
    for (const d of setsSnap.docs) {
      setMap.set(d.id, {
        title: String(d.data().title ?? ""),
        topic_id: String(d.data().topic_id ?? ""),
        is_published: d.data().is_published === true,
        is_active: d.data().is_active === true,
      });
    }
    const topicMap = new Map<string, { title: string; subject_id: string; is_published: boolean }>();
    for (const d of topicsSnap.docs) {
      topicMap.set(d.id, {
        title: String(d.data().title ?? ""),
        subject_id: String(d.data().subject_id ?? ""),
        is_published: d.data().is_published === true,
      });
    }
    const subjectMap = new Map<string, { title: string; is_published: boolean }>();
    for (const d of subjectsSnap.docs) {
      subjectMap.set(d.id, {
        title: String(d.data().title ?? ""),
        is_published: d.data().is_published === true,
      });
    }

    let items = mapSnapDocs(questionsSnap.docs).map((q) => {
      const rec = q as Record<string, unknown>;
      const setId = String(rec.question_set_id ?? "");
      const setMeta = setMap.get(setId);
      const resolvedTopicId = String(rec.topic_id ?? setMeta?.topic_id ?? "");
      const topicMeta = topicMap.get(resolvedTopicId);
      const resolvedSubjectId = String(rec.subject_id ?? topicMeta?.subject_id ?? "");
      const subjectMeta = subjectMap.get(resolvedSubjectId);
      const qStatus = String(rec.status ?? "");
      const setPublished = setMeta?.is_published ?? false;
      const setActive = setMeta?.is_active ?? false;
      const topicPublished = topicMeta?.is_published ?? false;
      const subjectPublished = subjectMeta?.is_published ?? false;

      return {
        ...rec,
        id: q.id,
        question_type: String(rec.question_type ?? ""),
        status: qStatus,
        difficulty: String(rec.difficulty ?? ""),
        prompt_markdown: String(rec.prompt_markdown ?? ""),
        subject_id: resolvedSubjectId || null,
        topic_id: resolvedTopicId || null,
        question_set_title: setMeta?.title ?? null,
        question_set_is_published: setPublished,
        question_set_is_active: setActive,
        topic_title: topicMeta?.title ?? null,
        topic_is_published: topicPublished,
        subject_title: subjectMeta?.title ?? null,
        subject_is_published: subjectPublished,
        student_visible:
          qStatus === "published" &&
          setPublished &&
          setActive &&
          topicPublished &&
          subjectPublished,
      };
    });

    if (subjectId && docIdSchema.safeParse(subjectId).success) {
      items = items.filter((q) => q.subject_id === subjectId);
    }
    if (topicId && docIdSchema.safeParse(topicId).success) {
      items = items.filter((q) => q.topic_id === topicId);
    }
    if (questionType && questionType !== "all") {
      items = items.filter((q) => q.question_type === questionType);
    }
    if (status && status !== "all") {
      items = items.filter((q) => q.status === status);
    }
    if (difficulty && difficulty !== "all") {
      items = items.filter((q) => q.difficulty === difficulty);
    }
    if (search) {
      items = items.filter(
        (q) =>
          String(q.prompt_markdown ?? "").toLowerCase().includes(search) ||
          String(q.id).toLowerCase().includes(search) ||
          String(q.subject_title ?? "").toLowerCase().includes(search) ||
          String(q.topic_title ?? "").toLowerCase().includes(search)
      );
    }

    items.sort(
      (a, b) =>
        Number((a as { display_order?: unknown }).display_order ?? 1) -
          Number((b as { display_order?: unknown }).display_order ?? 1) ||
        String((b as { created_at?: unknown }).created_at ?? "").localeCompare(
          String((a as { created_at?: unknown }).created_at ?? "")
        )
    );

    const total = items.length;
    const paginated = items.slice(offset, offset + limit);

    return { questions: paginated, total };
  }
);

export const POST = createProtectedRoute(
  {
    auth: "admin",
    routeName: "POST /api/admin/questions",
    bodySchema: questionInputSchema,
  },
  async ({ auth, body }) => {
    const question = await createStructuredQuestion(body);
    await bumpQuestionSetVersion(body.questionSetId, "curriculum").catch(() => {});

    await logAdminAudit({
      adminId: auth.userId,
      action: "question.create",
      targetType: "question",
      targetId: question.id,
      details: { questionSetId: body.questionSetId, type: body.questionType },
    });

    return NextResponse.json({ question }, { status: 201 });
  }
);
