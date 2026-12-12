import { z } from "zod";
import { createProtectedRoute } from "@/lib/http/handler";
import { getAdminDb } from "@/lib/firebase/admin";
import { docIdSchema } from "@/lib/validation/schemas";
import { logAdminAudit } from "@/modules/auth/server";
import { bumpQuestionSetVersion } from "@/modules/sync/service";
import { Errors } from "@/lib/http/errors";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/sync-overview",
  },
  async () => {
    const db = getAdminDb();
    const [currSetsSnap, practiceSetsSnap, ackSnap] = await Promise.all([
      db.collection("question_sets").get(),
      db.collection("practice_question_sets").get(),
      db.collection("student_sync_acknowledgments").get(),
    ]);

    const ackCountByKey = new Map<string, { count: number; latestSyncedAt: string | null }>();
    for (const doc of ackSnap.docs) {
      const d = doc.data();
      const key = `${String(d.kind ?? "practice")}::${String(d.set_id ?? "")}`;
      const prev = ackCountByKey.get(key) ?? { count: 0, latestSyncedAt: null };
      const syncedAt = (d.synced_at as string | undefined) ?? null;
      ackCountByKey.set(key, {
        count: prev.count + 1,
        latestSyncedAt:
          syncedAt && (!prev.latestSyncedAt || syncedAt > prev.latestSyncedAt)
            ? syncedAt
            : prev.latestSyncedAt,
      });
    }

    const sets = [
      ...practiceSetsSnap.docs.map((doc) => {
        const d = doc.data();
        const ack = ackCountByKey.get(`practice::${doc.id}`);
        return {
          id: doc.id,
          kind: "practice" as const,
          title: String(d.title ?? "Practice Set"),
          isPublished: Boolean(d.is_published),
          isWithdrawn: Boolean(d.is_withdrawn),
          version: Number(d.version ?? 1),
          offlinePolicy:
            d.offline_policy === "disabled" || d.offline_policy === "practice_only"
              ? d.offline_policy
              : "practice_only",
          syncedStudentsCount: ack?.count ?? 0,
          latestSyncedAt: ack?.latestSyncedAt ?? null,
          updatedAt: String(d.updated_at ?? d.created_at ?? ""),
        };
      }),
      ...currSetsSnap.docs
        .filter((doc) => !doc.data().is_archived)
        .map((doc) => {
          const d = doc.data();
          const ack = ackCountByKey.get(`curriculum::${doc.id}`);
          return {
            id: doc.id,
            kind: "curriculum" as const,
            title: String(d.title ?? "Curriculum Set"),
            isPublished: Boolean(d.is_published),
            isWithdrawn: Boolean(d.is_withdrawn),
            version: Number(d.version ?? 1),
            offlinePolicy:
              d.offline_policy === "disabled" ||
              d.offline_policy === "practice_only" ||
              d.offline_policy === "offline_assessment"
                ? d.offline_policy
                : "practice_only",
            syncedStudentsCount: ack?.count ?? 0,
            latestSyncedAt: ack?.latestSyncedAt ?? null,
            updatedAt: String(d.updated_at ?? d.created_at ?? ""),
          };
        }),
    ];

    return { sets };
  }
);

const patchSchema = z.object({
  setId: docIdSchema,
  kind: z.enum(["practice", "curriculum"]),
  offlinePolicy: z.enum(["disabled", "practice_only", "offline_assessment"]).optional(),
  isWithdrawn: z.boolean().optional(),
  bumpVersion: z.boolean().optional(),
});

export const PATCH = createProtectedRoute(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/sync-overview",
    bodySchema: patchSchema,
  },
  async ({ auth, body }) => {
    const db = getAdminDb();
    const collectionName = body.kind === "practice" ? "practice_question_sets" : "question_sets";
    const ref = db.collection(collectionName).doc(body.setId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Errors.notFound("Question set not found.", "NOT_FOUND");
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.offlinePolicy !== undefined) {
      updates.offline_policy =
        body.kind === "practice" && body.offlinePolicy === "offline_assessment"
          ? "practice_only"
          : body.offlinePolicy;
    }
    if (body.isWithdrawn !== undefined) {
      updates.is_withdrawn = body.isWithdrawn;
    }

    await ref.update(updates);
    let nextVersion = Number(snap.data()?.version ?? 1);
    if (body.bumpVersion || body.isWithdrawn !== undefined || body.offlinePolicy !== undefined) {
      nextVersion = await bumpQuestionSetVersion(body.setId, body.kind);
    }

    await logAdminAudit({
      adminId: auth.userId,
      action: "update_question_set_sync_policy",
      targetType: collectionName,
      targetId: body.setId,
      details: {
        offlinePolicy: updates.offline_policy,
        isWithdrawn: updates.is_withdrawn,
        version: nextVersion,
      },
    });

    return { setId: body.setId, version: nextVersion };
  }
);
