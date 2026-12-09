import { NextResponse } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { cleanupOrphanedUserData } from "@/modules/users/cleanup";

export const dynamic = "force-dynamic";

export async function POST() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const result = await cleanupOrphanedUserData({ force: true });

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "system.cleanup_orphans",
    targetType: "system",
    details: {
      deletedCount: result.deletedCount,
      orphanedUserCount: result.orphanedUserIds.length,
      collectionsCleaned: result.collectionsCleaned,
    },
  });

  return NextResponse.json(result, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}
