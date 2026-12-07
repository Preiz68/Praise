import React from "react";
import { requireActiveUser } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { ArenaHub } from "@/components/arena/ArenaHub";

export const dynamic = "force-dynamic";

const VALID_TABS = new Set(["overview", "find", "challenges", "active", "history", "leaderboards"]);

export default async function ArenaPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; opponent?: string }>;
}) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const sp = await searchParams;
  const db = getAdminDb();
  const [subjectsSnap, topicsSnap] = await Promise.all([
    db.collection("subjects").where("is_published", "==", true).get(),
    db.collection("topics").where("is_published", "==", true).get(),
  ]);

  const subjects = subjectsSnap.docs
    .map((s) => ({
      id: s.id,
      title: String(s.data().title ?? "Subject"),
      order: Number(s.data().display_order ?? 1),
      topics: topicsSnap.docs
        .filter((t) => t.data().subject_id === s.id)
        .sort((a, b) => Number(a.data().display_order ?? 1) - Number(b.data().display_order ?? 1))
        .map((t) => ({ id: t.id, title: String(t.data().title ?? "Topic") })),
    }))
    .sort((a, b) => a.order - b.order)
    .map(({ id, title, topics }) => ({ id, title, topics }));

  const initialTab = sp.tab && VALID_TABS.has(sp.tab) ? sp.tab : "overview";
  const initialOpponentId =
    sp.opponent && /^[a-zA-Z0-9_-]{1,128}$/.test(sp.opponent) ? sp.opponent : null;

  return (
    <ArenaHub
      currentUserId={auth.ctx.userId}
      subjects={subjects}
      initialTab={initialTab}
      initialOpponentId={initialOpponentId}
    />
  );
}
