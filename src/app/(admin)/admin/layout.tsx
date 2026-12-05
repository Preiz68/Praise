import React from "react";
import { redirect } from "next/navigation";
import { getCurrentSessionProfile } from "@/modules/auth/server";
import { AppShell, ADMIN_NAV_ITEMS } from "@/components/layout/AppShell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const auth = await getCurrentSessionProfile();
  if (!auth) {
    redirect("/login");
  }
  if (!auth.profile.is_active) {
    redirect("/login?error=account_inactive");
  }
  if (auth.profile.role !== "admin") {
    redirect("/dashboard");
  }

  return (
    <AppShell
      role="admin"
      userName={auth.profile.full_name}
      userEmail={auth.profile.email}
      navItems={ADMIN_NAV_ITEMS}
    >
      {children}
    </AppShell>
  );
}
