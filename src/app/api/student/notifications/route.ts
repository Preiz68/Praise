import { z } from "zod";
import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute } from "@/lib/http/handler";
import { Errors } from "@/lib/http/errors";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/student/notifications",
  },
  async ({ auth }) => {
    const db = getAdminDb();
    const snap = await db
      .collection("student_notifications")
      .where("student_id", "==", auth.userId)
      .get();

    const notifications = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
      .sort(
        (a, b) =>
          Date.parse(String((b as Record<string, unknown>).created_at ?? 0)) -
          Date.parse(String((a as Record<string, unknown>).created_at ?? 0))
      );

    return { notifications };
  }
);

const markReadSchema = z.object({
  notificationId: z.string().trim().min(1).max(160),
});

export const PATCH = createProtectedRoute(
  {
    auth: "user",
    routeName: "PATCH /api/student/notifications",
    bodySchema: markReadSchema,
  },
  async ({ auth, body }) => {
    const db = getAdminDb();
    const ref = db.collection("student_notifications").doc(body.notificationId);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.student_id !== auth.userId) {
      throw Errors.notFound("Notification not found.");
    }
    await ref.update({ is_read: true, read_at: new Date().toISOString() });
    return { ok: true };
  }
);
