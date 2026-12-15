import React from "react";
import { cookies } from "next/headers";
import { requireActiveUser } from "@/modules/auth/server";
import { ArenaHub } from "@/components/arena/ArenaHub";

export const dynamic = "force-dynamic";

const VALID_TABS = new Set(["overview", "find", "challenges", "active", "history", "leaderboards"]);

function getBackendBaseUrl(): string {
  return (
    process.env.BACKEND_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:4000"
  ).replace(/\/+$/, "");
}

export default async function ArenaPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; opponent?: string }>;
}) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const sp = await searchParams;
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  let subjects: Array<{ id: string; title: string; topics: Array<{ id: string; title: string }> }> =
    [];
  try {
    const res = await fetch(`${getBackendBaseUrl()}/api/student/subjects`, {
      headers: { cookie: cookieHeader },
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        subjects?: Array<{
          id: string;
          title: string;
          topics?: Array<{ id: string; title: string }>;
        }>;
      };
      subjects = (data.subjects ?? []).map((s) => ({
        id: s.id,
        title: s.title,
        topics: (s.topics ?? []).map((t) => ({ id: t.id, title: t.title })),
      }));
    }
  } catch {
    subjects = [];
  }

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
