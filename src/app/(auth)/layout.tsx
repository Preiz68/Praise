import React from "react";
import { redirect } from "next/navigation";
import { getCurrentSessionProfile } from "@/modules/auth/server";

export const dynamic = "force-dynamic";

export default async function AuthGroupLayout({ children }: { children: React.ReactNode }) {
  const auth = await getCurrentSessionProfile();
  if (auth?.profile.is_active) {
    redirect(auth.profile.role === "admin" ? "/admin" : "/dashboard");
  }
  return <>{children}</>;
}
