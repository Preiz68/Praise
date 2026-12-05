import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema, questionSetInputSchema } from "@/lib/validation/schemas";

const updateQuestionSetSchema = questionSetInputSchema.partial();

export const PATCH = createProtectedRoute<typeof updateQuestionSetSchema, { id: string }>(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/question-sets/[id]",
    bodySchema: updateQuestionSetSchema,
  },
  async ({ auth, body, params }) => {
    if (!docIdSchema.safeParse(params.id).success) {
      throw Errors.validation("Invalid question set ID");
    }

    const db = getAdminDb();
    const ref = db.collection("question_sets").doc(params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Errors.notFound("Question set not found");
    }

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = { updated_at: now };
    if (body.title !== undefined) updates.title = body.title;
    if (body.description !== undefined) updates.description = body.description;
    if (body.isActive !== undefined) updates.is_active = body.isActive;
    if (body.isPublished !== undefined) updates.is_published = body.isPublished;

    const topicId = String(snap.data()?.topic_id ?? "");
    const batch = db.batch();

    if (body.isActive === true && topicId) {
      const siblingActiveSnap = await db
        .collection("question_sets")
        .where("topic_id", "==", topicId)
        .where("is_active", "==", true)
        .get();
      for (const sibling of siblingActiveSnap.docs) {
        if (sibling.id !== params.id) {
          batch.update(sibling.ref, { is_active: false, updated_at: now });
        }
      }
    }

    batch.update(ref, updates);
    await batch.commit();

    const updated = await ref.get();

    await logAdminAudit({
      adminId: auth.userId,
      action: "question_set.update",
      targetType: "question_set",
      targetId: params.id,
      details: updates,
    });

    return { questionSet: { id: updated.id, ...updated.data() } };
  }
);
