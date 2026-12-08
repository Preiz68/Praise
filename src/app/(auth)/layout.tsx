import React from "react";
import { redirect } from "next/navigation";
import { getCurrentSessionProfile } from "@/modules/auth/server";

export const dynamic = "force-dynamic";

export default async function AuthGroupLayout({ children }: { children: React.ReactNode }) {
  let redirectTarget: string | null = null;
  try {
    const auth = await getCurrentSessionProfile();
    if (auth?.profile.is_active) {
      redirectTarget = auth.profile.role === "admin" ? "/admin" : "/dashboard";
    }
  } catch {
    // Allow auth pages to render even if session lookup fails
  }
  if (redirectTarget) {
    redirect(redirectTarget);
  }
  return <>{children}</>;
}
