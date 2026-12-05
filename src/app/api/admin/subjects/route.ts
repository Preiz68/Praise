import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { subjectInputSchema } from "@/lib/validation/schemas";
import { slugify } from "@/lib/utils/format";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const db = getAdminDb();
  const snap = await db.collection("subjects").orderBy("display_order", "asc").get();
  const subjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  return NextResponse.json({ subjects });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = subjectInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validation failed" },
      { status: 400 }
    );
  }

  const db = getAdminDb();
  const slug = slugify(parsed.data.slug ?? parsed.data.title);
  const existingSlug = await db.collection("subjects").where("slug", "==", slug).limit(1).get();
  const finalSlug = existingSlug.empty ? slug : `${slug}-${Date.now()}`;

  const now = new Date().toISOString();
  const ref = db.collection("subjects").doc();
  const docData = {
    title: parsed.data.title,
    slug: finalSlug,
    description: parsed.data.description,
    display_order: parsed.data.displayOrder,
    is_published: parsed.data.isPublished,
    created_by: auth.ctx.userId,
    created_at: now,
    updated_at: now,
  };
  await ref.set(docData);

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "subject.create",
    targetType: "subject",
    targetId: ref.id,
    details: { title: docData.title },
  });

  return NextResponse.json({ subject: { id: ref.id, ...docData } }, { status: 201 });
}
