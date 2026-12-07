import { createProtectedRoute } from "@/lib/http/handler";
import { getAdminDb } from "@/lib/firebase/admin";
import { logAdminAudit } from "@/modules/auth/server";
import { adminUpdateArenaConfigSchema } from "@/lib/validation/arena-schemas";
import {
  getAcademicLevelsConfig,
  getAchievementDefinitions,
  getArenaConfig,
} from "@/modules/arena/config";
import { Errors } from "@/lib/http/errors";

export const GET = createProtectedRoute(
  { auth: "admin", routeName: "GET /api/admin/arena/config" },
  async () => {
    const [arenaConfig, academicLevels, achievements] = await Promise.all([
      getArenaConfig(),
      getAcademicLevelsConfig(),
      getAchievementDefinitions(),
    ]);
    return { arenaConfig, academicLevels, achievements };
  }
);

export const PATCH = createProtectedRoute(
  {
    auth: "admin",
    routeName: "PATCH /api/admin/arena/config",
    bodySchema: adminUpdateArenaConfigSchema,
  },
  async ({ auth, body }) => {
    const db = getAdminDb();
    const now = new Date().toISOString();
    const batch = db.batch();

    if (body.arenaConfig) {
      const c = body.arenaConfig;
      if (!c.allowedQuestionCounts.includes(c.defaultQuestionCount)) {
        throw Errors.validation("Default question count must be one of the allowed counts.");
      }
      if (!c.allowedDurationsSeconds.includes(c.defaultDurationSeconds)) {
        throw Errors.validation("Default duration must be one of the allowed durations.");
      }
      batch.set(db.collection("platform_settings").doc("arena_config"), {
        value: c,
        updated_by: auth.userId,
        updated_at: now,
      });
    }

    if (body.academicLevels) {
      const sorted = [...body.academicLevels].sort(
        (a, b) => a.minTopicsMastered - b.minTopicsMastered
      );
      for (let i = 0; i < sorted.length; i++) {
        const tier = sorted[i]!;
        if (i === 0 && tier.minTopicsMastered !== 0) {
          throw Errors.validation("The first Academic Status tier must start at 0 topics.");
        }
        if (i > 0 && tier.minTopicsMastered <= sorted[i - 1]!.minTopicsMastered) {
          throw Errors.validation("Academic Status thresholds must be strictly increasing.");
        }
      }
      const normalized = sorted.map((tier, i) => ({
        ...tier,
        level: i + 1,
        maxTopicsMastered:
          i < sorted.length - 1 ? sorted[i + 1]!.minTopicsMastered - 1 : null,
      }));
      batch.set(db.collection("platform_settings").doc("academic_levels"), {
        value: normalized,
        updated_by: auth.userId,
        updated_at: now,
      });
    }

    if (body.achievements) {
      for (const a of body.achievements) {
        batch.set(db.collection("achievement_definitions").doc(a.code), {
          ...a,
          updated_by: auth.userId,
          updated_at: now,
        });
      }
    }

    await batch.commit();
    await logAdminAudit({
      adminId: auth.userId,
      action: "arena.config.update",
      targetType: "platform_settings",
      targetId: "arena",
      details: {
        updatedArenaConfig: Boolean(body.arenaConfig),
        updatedAcademicLevels: Boolean(body.academicLevels),
        updatedAchievements: body.achievements?.map((a) => a.code) ?? [],
      },
    });

    return { ok: true };
  }
);