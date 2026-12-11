import { z } from "zod";
import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute, Errors } from "@/lib/http/handler";
import { docIdSchema } from "@/lib/validation/schemas";
import type { AdminNotificationRecord } from "@/modules/assessment-security/review-service";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/notifications",
  },
  async ({ request }) => {
    const unreadOnly = request.nextUrl.searchParams.get("unreadOnly") === "1";
    const db = getAdminDb();
    const snap = await db.collection("admin_notifications").get();

    const all = snap.docs
      .map((d) => d.data() as AdminNotificationRecord)
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

    const unreadCount = all.filter((n) => !n.is_read).length;
    const notifications = unreadOnly ? all.filter((n) => !n.is_read) : all.slice(0, 50);

    return { notifications, unreadCount };
  }
);

const markReadSchema = z.object({
  notificationId: docIdSchema.optional(),
  markAllRead: z.boolean().optional(),
});

export const PATCH = createProtectedRoute(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/notifications",
    bodySchema: markReadSchema,
  },
  async ({ body }) => {
    const db = getAdminDb();
    const now = new Date().toISOString();

    if (body.markAllRead) {
      const snap = await db
        .collection("admin_notifications")
        .where("is_read", "==", false)
        .get();
      if (!snap.empty) {
        const batch = db.batch();
        for (const doc of snap.docs) {
          batch.update(doc.ref, { is_read: true, read_at: now });
        }
        await batch.commit();
      }
      return { ok: true, updated: snap.size };
    }

    if (!body.notificationId) {
      throw Errors.validation("notificationId or markAllRead is required");
    }

    const ref = db.collection("admin_notifications").doc(body.notificationId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Errors.notFound("Notification not found");
    }
    await ref.update({ is_read: true, read_at: now });

    return { ok: true, updated: 1 };
  }
);
