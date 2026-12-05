import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { reorderTopicsSchema } from "@/lib/validation/schemas";

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = reorderTopicsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  const db = getAdminDb();
  const batch = db.batch();
  const now = new Date().toISOString();
  const { subjectId, orderedTopicIds } = parsed.data;

  for (let i = 0; i < orderedTopicIds.length; i++) {
    const ref = db.collection("topics").doc(orderedTopicIds[i]!);
    batch.update(ref, { display_order: i + 1, updated_at: now });
  }

  await batch.commit();

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "topics.reorder",
    targetType: "subject",
    targetId: subjectId,
    details: { orderedTopicIds },
  });

  return NextResponse.json({ ok: true });
}
