import { z } from "zod";
import { logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { chunkArray } from "@/lib/firebase/firestore-helpers";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";

const bulkActionSchema = z.object({
  questionIds: z.array(docIdSchema).min(1).max(250),
  action: z.enum([
    "move",
    "set_difficulty",
    "set_marks",
    "set_status",
    "duplicate",
    "delete",
  ]),
  targetQuestionSetId: docIdSchema.optional(),
  difficulty: z.enum(["easy", "medium", "hard", "very_hard"]).optional(),
  marks: z.number().min(0.5).max(1000).optional(),
  status: z.enum(["draft", "needs_review", "published", "archived"]).optional(),
});

export const POST = createProtectedRoute(
  {
    auth: "admin",
    routeName: "POST /api/admin/questions/bulk-action",
    bodySchema: bulkActionSchema,
  },
  async ({ auth, body }) => {
    const db = getAdminDb();
    const now = new Date().toISOString();
    const ids = Array.from(new Set(body.questionIds));

    let deletedCount = 0;
    let archivedCount = 0;

    if (body.action === "move") {
      if (!body.targetQuestionSetId) {
        throw Errors.validation("targetQuestionSetId is required for move action");
      }
      const setSnap = await db.collection("question_sets").doc(body.targetQuestionSetId).get();
      if (!setSnap.exists) {
        throw Errors.notFound("Target question set not found");
      }
      const topicId = (setSnap.data()?.topic_id as string | null) ?? null;
      let subjectId: string | null = null;
      if (topicId) {
        const topicSnap = await db.collection("topics").doc(topicId).get();
        subjectId = (topicSnap.data()?.subject_id as string | null) ?? null;
      }

      for (const chunk of chunkArray(ids, 200)) {
        const batch = db.batch();
        for (const id of chunk) {
          batch.update(db.collection("questions").doc(id), {
            question_set_id: body.targetQuestionSetId,
            topic_id: topicId,
            subject_id: subjectId,
            updated_at: now,
          });
        }
        await batch.commit();
      }
    } else if (body.action === "set_difficulty") {
      if (!body.difficulty) throw Errors.validation("difficulty is required");
      for (const chunk of chunkArray(ids, 200)) {
        const batch = db.batch();
        for (const id of chunk) {
          batch.update(db.collection("questions").doc(id), {
            difficulty: body.difficulty,
            updated_at: now,
          });
        }
        await batch.commit();
      }
    } else if (body.action === "set_marks") {
      if (body.marks === undefined) throw Errors.validation("marks is required");
      for (const chunk of chunkArray(ids, 200)) {
        const batch = db.batch();
        for (const id of chunk) {
          batch.update(db.collection("questions").doc(id), {
            marks: body.marks,
            updated_at: now,
          });
        }
        await batch.commit();
      }
    } else if (body.action === "set_status") {
      if (!body.status) throw Errors.validation("status is required");
      for (const chunk of chunkArray(ids, 200)) {
        const batch = db.batch();
        for (const id of chunk) {
          batch.update(db.collection("questions").doc(id), {
            status: body.status,
            updated_at: now,
          });
        }
        await batch.commit();
      }
    } else if (body.action === "duplicate") {
      for (const id of ids) {
        const qSnap = await db.collection("questions").doc(id).get();
        if (!qSnap.exists) continue;
        const qData = qSnap.data()!;
        const [optsSnap, ansSnap] = await Promise.all([
          db.collection("question_options").where("question_id", "==", id).get(),
          db.collection("accepted_answers").where("question_id", "==", id).get(),
        ]);

        const batch = db.batch();
        const newQRef = db.collection("questions").doc();
        batch.set(newQRef, {
          ...qData,
          prompt_markdown: `${String(qData.prompt_markdown ?? "")} (Copy)`,
          status: "draft",
          created_at: now,
          updated_at: now,
        });

        const optIdMap = new Map<string, string>();
        for (const optDoc of optsSnap.docs) {
          const newOptRef = db.collection("question_options").doc();
          optIdMap.set(optDoc.id, newOptRef.id);
          batch.set(newOptRef, {
            ...optDoc.data(),
            question_id: newQRef.id,
            created_at: now,
          });
        }

        for (const ansDoc of ansSnap.docs) {
          const ansData = ansDoc.data();
          const newAnsRef = db.collection("accepted_answers").doc();
          batch.set(newAnsRef, {
            ...ansData,
            question_id: newQRef.id,
            correct_option_id: ansData.correct_option_id
              ? (optIdMap.get(String(ansData.correct_option_id)) ?? null)
              : null,
            created_at: now,
          });
        }

        await batch.commit();
      }
    } else if (body.action === "delete") {
      for (const id of ids) {
        const respSnap = await db
          .collection("assessment_responses")
          .where("question_id", "==", id)
          .limit(1)
          .get();

        if (!respSnap.empty) {
          await db.collection("questions").doc(id).update({
            status: "archived",
            updated_at: now,
          });
          archivedCount++;
        } else {
          const batch = db.batch();
          batch.delete(db.collection("questions").doc(id));
          const [opts, ans] = await Promise.all([
            db.collection("question_options").where("question_id", "==", id).get(),
            db.collection("accepted_answers").where("question_id", "==", id).get(),
          ]);
          for (const d of opts.docs) batch.delete(d.ref);
          for (const d of ans.docs) batch.delete(d.ref);
          await batch.commit();
          deletedCount++;
        }
      }
    }

    await logAdminAudit({
      adminId: auth.userId,
      action: `questions.bulk_${body.action}`,
      targetType: "question",
      targetId: ids[0]!,
      details: { count: ids.length, action: body.action, deletedCount, archivedCount },
    });

    return { ok: true, affectedCount: ids.length, deletedCount, archivedCount };
  }
);
