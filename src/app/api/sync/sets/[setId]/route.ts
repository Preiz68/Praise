import { createProtectedRoute } from "@/lib/http/handler";
import { Errors } from "@/lib/http/errors";
import { docIdSchema } from "@/lib/validation/schemas";
import { getSyncSetChunk } from "@/modules/sync/service";

export const GET = createProtectedRoute(
  {
    auth: "user",
    routeName: "GET /api/sync/sets/[setId]",
    rateLimit: { keyPrefix: "sync-set-chunk", maxRequests: 120, windowMs: 60_000 },
  },
  async ({ request, params }) => {
    const parsedId = docIdSchema.safeParse(params.setId);
    if (!parsedId.success) {
      throw Errors.validation("Invalid question set ID.");
    }

    const rawKind = request.nextUrl.searchParams.get("kind");
    const kind = rawKind === "curriculum" ? "curriculum" : "practice";

    const rawCursor = Number(request.nextUrl.searchParams.get("cursor") ?? "0");
    const cursor = Number.isFinite(rawCursor) && rawCursor >= 0 ? Math.floor(rawCursor) : 0;

    const rawLimit = Number(request.nextUrl.searchParams.get("limit") ?? "50");
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;

    return getSyncSetChunk({
      kind,
      setId: parsedId.data,
      cursor,
      limit,
    });
  }
);
