import { NextResponse } from "next/server";
import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { mapSnapDocs } from "@/lib/firebase/firestore-helpers";
import { createProtectedRoute } from "@/lib/http/handler";
import { docIdSchema, questionSetInputSchema } from "@/lib/validation/schemas";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/question-sets",
  },
  async ({ request }) => {
    const topicId = request.nextUrl.searchParams.get("topicId");
    const db = getAdminDb();

    const snap =
      topicId && docIdSchema.safeParse(topicId).success
        ? await db.collection("question_sets").where("topic_id", "==", topicId).get()
        : await db.collection("question_sets").get();

    const questionSets = mapSnapDocs(snap.docs).sort((a, b) =>
      String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))
    );

    return { questionSets };
  }
);

export const POST = createProtectedRoute(
  {
    auth: "admin",
    routeName: "POST /api/admin/question-sets",
    bodySchema: questionSetInputSchema,
  },
  async ({ auth, body }) => {
    const db = getAdminDb();
    const now = new Date().toISOString();
    const ref = db.collection("question_sets").doc();
    const docData = {
      topic_id: body.topicId,
      title: body.title,
      description: body.description,
      is_active: body.isActive,
      is_published: body.isPublished,
      created_at: now,
      updated_at: now,
    };

    const batch = db.batch();
    // Enforce single active question set per topic invariant
    if (body.isActive) {
      const siblingActiveSnap = await db
        .collection("question_sets")
        .where("topic_id", "==", body.topicId)
        .where("is_active", "==", true)
        .get();
      for (const sibling of siblingActiveSnap.docs) {
        batch.update(sibling.ref, { is_active: false, updated_at: now });
      }
    }
    batch.set(ref, docData);
    await batch.commit();

    await logAdminAudit({
      adminId: auth.userId,
      action: "question_set.create",
      targetType: "question_set",
      targetId: ref.id,
      details: { title: docData.title, topicId: docData.topic_id },
    });

    return NextResponse.json({ questionSet: { id: ref.id, ...docData } }, { status: 201 });
  }
);
