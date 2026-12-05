import { NextResponse } from "next/server";
import { requireActiveUser } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { mapSnapDocs } from "@/lib/firebase/firestore-helpers";

export async function GET() {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  const db = getAdminDb();
  const [subjectsSnap, topicsSnap, setsSnap] = await Promise.all([
    db.collection("subjects").where("is_published", "==", true).get(),
    db.collection("topics").where("is_published", "==", true).get(),
    db.collection("practice_question_sets").where("is_published", "==", true).get(),
  ]);

  const subjects = mapSnapDocs(subjectsSnap.docs).sort(
    (a, b) => Number(a.display_order ?? 1) - Number(b.display_order ?? 1)
  );

  const topics = mapSnapDocs(topicsSnap.docs).sort(
    (a, b) => Number(a.display_order ?? 1) - Number(b.display_order ?? 1)
  );

  const practiceSets = setsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  return NextResponse.json({ subjects, topics, practiceSets });
}
