import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema, topicInputSchema } from "@/lib/validation/schemas";

const updateTopicSchema = topicInputSchema.partial();

export const PATCH = createProtectedRoute<typeof updateTopicSchema, { id: string }>(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/topics/[id]",
    bodySchema: updateTopicSchema,
  },
  async ({ auth, body, params }) => {
    if (!docIdSchema.safeParse(params.id).success) {
      throw Errors.validation("Invalid topic ID");
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.title !== undefined) updates.title = body.title;
    if (body.description !== undefined) updates.description = body.description;
    if (body.displayOrder !== undefined) updates.display_order = body.displayOrder;
    if (body.isArchived !== undefined) {
      updates.is_archived = body.isArchived;
      if (body.isArchived) {
        updates.is_published = false;
      }
    }
    if (body.isPublished !== undefined && body.isArchived !== true) {
      updates.is_published = body.isPublished;
    }
    if (body.masteryThreshold !== undefined) updates.mastery_threshold = body.masteryThreshold;
    if (body.shuffleQuestions !== undefined) {
      updates.assessment_config = {
        shuffle_questions: body.shuffleQuestions,
        allow_retakes: true,
      };
    }

    const ref = getAdminDb().collection("topics").doc(params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
    }

    await ref.update(updates);
    const updated = await ref.get();

    await logAdminAudit({
      adminId: auth.userId,
      action: "topic.update",
      targetType: "topic",
      targetId: params.id,
      details: updates,
    });

    return { topic: { id: updated.id, ...updated.data() } };
  }
);

export const DELETE = createProtectedRoute<undefined, { id: string }>(
  {
    auth: "admin",
    routeName: "DELETE /api/admin/topics/[id]",
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.id).success) {
      throw Errors.validation("Invalid topic ID");
    }

    const db = getAdminDb();
    const topicRef = db.collection("topics").doc(params.id);
    const [topicSnap, setsSnap, attemptsSnap] = await Promise.all([
      topicRef.get(),
      db.collection("question_sets").where("topic_id", "==", params.id).limit(1).get(),
      db.collection("assessment_attempts").where("topic_id", "==", params.id).limit(1).get(),
    ]);

    if (!topicSnap.exists) {
      throw Errors.notFound("Topic not found", "TOPIC_NOT_FOUND");
    }

    if (!attemptsSnap.empty) {
      throw Errors.conflict(
        "Cannot delete a topic with recorded student assessment attempts. Unpublish it instead."
      );
    }

    if (!setsSnap.empty) {
      throw Errors.conflict(
        "Cannot delete a topic that still contains question sets. Remove its question sets first."
      );
    }

    await topicRef.delete();
    await logAdminAudit({
      adminId: auth.userId,
      action: "topic.delete",
      targetType: "topic",
      targetId: params.id,
    });

    return { ok: true };
  }
);
