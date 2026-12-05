import React from "react";
import { redirect } from "next/navigation";
import { getCurrentSessionProfile } from "@/modules/auth/server";
import { AppShell, STUDENT_NAV_ITEMS } from "@/components/layout/AppShell";

export const dynamic = "force-dynamic";

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const auth = await getCurrentSessionProfile();
  if (!auth) {
    redirect("/login");
  }
  if (!auth.profile.is_active) {
    redirect("/login?error=account_inactive");
  }
  if (auth.profile.role === "admin") {
    redirect("/admin");
  }

  return (
    <AppShell
      role="student"
      userName={auth.profile.full_name}
      userEmail={auth.profile.email}
      navItems={STUDENT_NAV_ITEMS}
    >
      {children}
    </AppShell>
  );
}
