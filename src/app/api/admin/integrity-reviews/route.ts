import { getAdminDb } from "@/lib/firebase/admin";
import { createProtectedRoute } from "@/lib/http/handler";
import type { IntegrityReviewRecord } from "@/modules/assessment-security/review-service";

export const GET = createProtectedRoute(
  {
    auth: "admin",
    routeName: "GET /api/admin/integrity-reviews",
  },
  async ({ request }) => {
    const status = request.nextUrl.searchParams.get("status");
    const db = getAdminDb();
    const snap = await db.collection("assessment_integrity_reviews").get();

    let reviews = snap.docs
      .map((d) => d.data() as IntegrityReviewRecord)
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

    if (status && status !== "all") {
      reviews = reviews.filter((r) => r.review_status === status);
    }

    return { reviews };
  }
);
