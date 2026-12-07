import React from "react";
import { notFound } from "next/navigation";
import { requireActiveUser } from "@/modules/auth/server";
import { BattleArenaRunner } from "@/components/arena/BattleArenaRunner";

export const dynamic = "force-dynamic";

export default async function BattlePage({
  params,
}: {
  params: Promise<{ battleId: string }>;
}) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return null;

  const { battleId } = await params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(battleId)) notFound();

  return <BattleArenaRunner battleId={battleId} currentUserId={auth.ctx.userId} />;
}
