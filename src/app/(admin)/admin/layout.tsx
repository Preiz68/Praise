import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE_NAME } from "@/lib/firebase/admin";
import { getCurrentSessionProfile } from "@/modules/auth/server";
import { AppShell, ADMIN_NAV_ITEMS } from "@/components/layout/AppShell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const auth = await getCurrentSessionProfile();
  if (!auth) {
    const cookieStore = await cookies();
    if (cookieStore.has(SESSION_COOKIE_NAME)) {
      redirect("/api/auth/logout?reason=session_expired");
    }
    redirect("/login");
  }
  if (!auth.profile.is_active) {
    redirect("/api/auth/logout?reason=account_inactive");
  }
  if (auth.profile.role !== "admin") {
    redirect("/dashboard");
  }

  return (
    <AppShell
      role="admin"
      userId={auth.userId}
      userName={auth.profile.full_name}
      userEmail={auth.profile.email}
      navItems={ADMIN_NAV_ITEMS}
    >
      {children}
    </AppShell>
  );
}
