import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema, subjectInputSchema } from "@/lib/validation/schemas";
import { slugify } from "@/lib/utils/format";

const updateSubjectSchema = subjectInputSchema.partial();

export const PATCH = createProtectedRoute<typeof updateSubjectSchema, { id: string }>(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/subjects/[id]",
    bodySchema: updateSubjectSchema,
  },
  async ({ auth, body, params }) => {
    if (!docIdSchema.safeParse(params.id).success) {
      throw Errors.validation("Invalid subject ID");
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.title !== undefined) updates.title = body.title;
    if (body.slug !== undefined) updates.slug = slugify(body.slug);
    if (body.subjectCode !== undefined) updates.subject_code = body.subjectCode;
    if (body.icon !== undefined) updates.icon = body.icon;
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

    const ref = getAdminDb().collection("subjects").doc(params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Errors.notFound("Subject not found", "SUBJECT_NOT_FOUND");
    }

    await ref.update(updates);
    const updated = await ref.get();

    await logAdminAudit({
      adminId: auth.userId,
      action: "subject.update",
      targetType: "subject",
      targetId: params.id,
      details: updates,
    });

    return { subject: { id: updated.id, ...updated.data() } };
  }
);

export const DELETE = createProtectedRoute<undefined, { id: string }>(
  {
    auth: "admin",
    routeName: "DELETE /api/admin/subjects/[id]",
  },
  async ({ auth, params }) => {
    if (!docIdSchema.safeParse(params.id).success) {
      throw Errors.validation("Invalid subject ID");
    }

    const db = getAdminDb();
    const subjectRef = db.collection("subjects").doc(params.id);
    const [subjectSnap, childTopicsSnap, attemptsSnap] = await Promise.all([
      subjectRef.get(),
      db.collection("topics").where("subject_id", "==", params.id).limit(1).get(),
      db.collection("assessment_attempts").where("subject_id", "==", params.id).limit(1).get(),
    ]);

    if (!subjectSnap.exists) {
      throw Errors.notFound("Subject not found", "SUBJECT_NOT_FOUND");
    }

    if (!attemptsSnap.empty) {
      throw Errors.conflict(
        "Cannot delete a subject with recorded student assessment history. Unpublish it instead."
      );
    }

    if (!childTopicsSnap.empty) {
      throw Errors.conflict(
        "Cannot delete a subject that still contains topics. Delete or move its topics first."
      );
    }

    await subjectRef.delete();
    await logAdminAudit({
      adminId: auth.userId,
      action: "subject.delete",
      targetType: "subject",
      targetId: params.id,
    });

    return { ok: true };
  }
);
